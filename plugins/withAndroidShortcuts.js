const fs = require('node:fs');
const path = require('node:path');
const {
  withAndroidManifest,
  withDangerousMod,
  withStringsXml,
} = require('@expo/config-plugins');

const SHORT_LABEL = 'Library';
const LONG_LABEL = 'Shuffle library';

function shortcutXml(packageName) {
  return `<?xml version="1.0" encoding="utf-8"?>
<shortcuts xmlns:android="http://schemas.android.com/apk/res/android">
  <shortcut
    android:shortcutId="shuffle-library"
    android:enabled="true"
    android:icon="@mipmap/ic_launcher"
    android:shortcutShortLabel="@string/shortcut_shuffle_library_short"
    android:shortcutLongLabel="@string/shortcut_shuffle_library">
    <intent
      android:action="android.intent.action.VIEW"
      android:data="laila:///shuffle?target=library&amp;shortcut=shuffle-library"
      android:targetPackage="${packageName}"
      android:targetClass="${packageName}.MainActivity" />
  </shortcut>
</shortcuts>
`;
}

module.exports = function withAndroidShortcuts(config) {
  config = withStringsXml(config, (mod) => {
    const strings = mod.modResults.resources.string ?? [];
    const ensure = (name, value) => {
      if (!strings.some((entry) => entry.$?.name === name)) {
        strings.push({ $: { name }, _: value });
      }
    };
    ensure('shortcut_shuffle_library', LONG_LABEL);
    ensure('shortcut_shuffle_library_short', SHORT_LABEL);
    mod.modResults.resources.string = strings;
    return mod;
  });

  config = withAndroidManifest(config, (mod) => {
    const application = mod.modResults.manifest.application?.[0];
    const activity = application?.activity?.find((item) =>
      String(item.$?.['android:name'] ?? '').includes('MainActivity'),
    );
    if (activity) {
      activity['meta-data'] = activity['meta-data'] ?? [];
      if (
        !activity['meta-data'].some(
          (item) => item.$?.['android:name'] === 'android.app.shortcuts',
        )
      ) {
        activity['meta-data'].push({
          $: {
            'android:name': 'android.app.shortcuts',
            'android:resource': '@xml/shortcuts',
          },
        });
      }
    }
    return mod;
  });

  config = withDangerousMod(config, [
    'android',
    async (mod) => {
      const packageName = mod.android?.package ?? 'app.laila.music';
      const xmlDir = path.join(
        mod.modRequest.platformProjectRoot,
        'app/src/main/res/xml',
      );
      fs.mkdirSync(xmlDir, { recursive: true });
      fs.writeFileSync(
        path.join(xmlDir, 'shortcuts.xml'),
        shortcutXml(packageName),
      );
      return mod;
    },
  ]);

  return config;
};
