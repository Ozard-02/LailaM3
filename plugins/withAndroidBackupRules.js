const fs = require('node:fs');
const path = require('node:path');
const { withAndroidManifest, withDangerousMod } = require('@expo/config-plugins');

const BACKUP_RULES = '@xml/laila_backup_rules';
const EXTRACTION_RULES = '@xml/laila_data_extraction_rules';

/**
 * Keep the local library out of Android cloud backup and device transfer.
 * Credentials already live in Expo SecureStore and are excluded there; this
 * rule makes the database, audio, covers and legacy JSON state explicit too.
 *
 * `expo-secure-store` is configured with `configureAndroidBackup: false` so
 * these rules replace its shared-preference-only template instead of racing it.
 */
// The shared-preference include is a whitelist. Everything else (SQLite/,
// laila-downloads/, laila-covers/, laila-state/) is outside it and therefore
// not backed up or transferred; SecureStore is excluded inside the whitelist.
const BACKUP_CONTENT = `<?xml version="1.0" encoding="utf-8"?>
<full-backup-content>
  <include domain="sharedpref" path="."/>
  <exclude domain="sharedpref" path="SecureStore"/>
</full-backup-content>
`;

const DATA_EXTRACTION = `<?xml version="1.0" encoding="utf-8"?>
<data-extraction-rules>
  <cloud-backup>
    <include domain="sharedpref" path="."/>
    <exclude domain="sharedpref" path="SecureStore"/>
  </cloud-backup>
  <device-transfer>
    <include domain="sharedpref" path="."/>
    <exclude domain="sharedpref" path="SecureStore"/>
  </device-transfer>
</data-extraction-rules>
`;

module.exports = function withAndroidBackupRules(config) {
  config = withAndroidManifest(config, (mod) => {
    const application = mod.modResults.manifest.application?.[0];
    if (!application) return mod;
    application.$['android:fullBackupContent'] = BACKUP_RULES;
    application.$['android:dataExtractionRules'] = EXTRACTION_RULES;
    return mod;
  });

  config = withDangerousMod(config, [
    'android',
    async (mod) => {
      const xmlDir = path.join(
        mod.modRequest.platformProjectRoot,
        'app/src/main/res/xml',
      );
      fs.mkdirSync(xmlDir, { recursive: true });
      fs.writeFileSync(path.join(xmlDir, 'laila_backup_rules.xml'), BACKUP_CONTENT);
      fs.writeFileSync(
        path.join(xmlDir, 'laila_data_extraction_rules.xml'),
        DATA_EXTRACTION,
      );
      return mod;
    },
  ]);

  return config;
};
