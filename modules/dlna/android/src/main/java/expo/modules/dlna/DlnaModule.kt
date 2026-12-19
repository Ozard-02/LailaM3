package expo.modules.dlna

import android.content.Context
import android.net.wifi.WifiManager
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import org.xmlpull.v1.XmlPullParser
import org.xmlpull.v1.XmlPullParserFactory
import java.io.StringReader
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.HttpURLConnection
import java.net.InetAddress
import java.net.SocketTimeoutException
import java.net.URL

private const val SSDP_HOST = "239.255.255.250"
private const val SSDP_PORT = 1900
private const val SEARCH_TARGET = "urn:schemas-upnp-org:device:MediaRenderer:1"
private const val MAX_DESCRIPTION_BYTES = 256 * 1024

/**
 * Minimal SSDP/UPnP discovery for DLNA media renderers. The network socket and
 * the device-description XML stay on the native side; JS only receives plain
 * renderer records. No cloud service is involved.
 */
class DlnaModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("Dlna")

    AsyncFunction("discover") Coroutine { timeoutMs: Int ->
      // The Coroutine builder already runs off the main thread; the socket
      // loop and description fetches block only this module call.
      discoverRenderers(appContext.reactContext, timeoutMs.coerceIn(1000, 8000))
    }
  }
}

private data class Renderer(
  val id: String,
  val name: String,
  val manufacturer: String?,
  val model: String?,
  val location: String,
  val controlUrl: String,
  val renderingControlUrl: String?,
)

private suspend fun discoverRenderers(context: Context?, timeoutMs: Int): List<Map<String, Any?>> {
  val locations = linkedSetOf<String>()
  var multicastLock: WifiManager.MulticastLock? = null

  try {
    if (context != null) {
      val wifi = context.applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager
      multicastLock = wifi?.createMulticastLock("laila-dlna")?.apply {
        setReferenceCounted(false)
        try {
          acquire()
        } catch (_: Exception) {
          // Discovery still works on networks that deliver unicast responses.
        }
      }
    }

    DatagramSocket().use { socket ->
      socket.soTimeout = 400
      val target = InetAddress.getByName(SSDP_HOST)
      val search = searchPacket()
      val deadline = System.currentTimeMillis() + timeoutMs
      var nextSend = 0L

      while (System.currentTimeMillis() < deadline) {
        val now = System.currentTimeMillis()
        if (now >= nextSend) {
          socket.send(DatagramPacket(search, search.size, target, SSDP_PORT))
          nextSend = now + 1000
        }

        val buffer = ByteArray(4096)
        val response = DatagramPacket(buffer, buffer.size)
        try {
          socket.receive(response)
        } catch (_: SocketTimeoutException) {
          continue
        } catch (_: Exception) {
          continue
        }

        val text = String(response.data, response.offset, response.length, Charsets.UTF_8)
        header(text, "location")?.let(locations::add)
      }
    }
  } catch (_: Exception) {
    // Discovery is best-effort: return whatever arrived before the failure.
  } finally {
    try {
      multicastLock?.release()
    } catch (_: Exception) {
      // Already released.
    }
  }

  return coroutineScope {
    locations
      .map { location ->
        async {
          try {
            describe(location)
          } catch (_: Exception) {
            null
          }
        }
      }
      .awaitAll()
      .filterNotNull()
      .distinctBy { it.id }
      .map {
        mapOf(
          "id" to it.id,
          "name" to it.name,
          "manufacturer" to it.manufacturer,
          "model" to it.model,
          "location" to it.location,
          "controlUrl" to it.controlUrl,
          "renderingControlUrl" to it.renderingControlUrl,
        )
      }
  }
}

private fun searchPacket(): ByteArray =
  (
    "M-SEARCH * HTTP/1.1\r\n" +
      "HOST: $SSDP_HOST:$SSDP_PORT\r\n" +
      "MAN: \"ssdp:discover\"\r\n" +
      "MX: 2\r\n" +
      "ST: $SEARCH_TARGET\r\n" +
      "USER-AGENT: Laila/0.1 UPnP/1.1\r\n" +
      "\r\n"
    ).toByteArray(Charsets.US_ASCII)

private fun header(response: String, name: String): String? =
  response.lineSequence()
    .firstOrNull { it.substringBefore(':').trim().equals(name, ignoreCase = true) }
    ?.substringAfter(':')
    ?.trim()
    ?.takeIf { it.isNotEmpty() }

private fun describe(location: String): Renderer? {
  val xml = fetchText(location) ?: return null
  val factory = XmlPullParserFactory.newInstance().apply { isNamespaceAware = false }
  val parser = factory.newPullParser()
  parser.setInput(StringReader(xml))

  var deviceDepth = 0
  var inService = false
  var currentTag: String? = null
  var friendlyName: String? = null
  var udn: String? = null
  var manufacturer: String? = null
  var modelName: String? = null
  var serviceType: String? = null
  var serviceControl: String? = null
  var avControl: String? = null
  var renderingControl: String? = null

  var event = parser.eventType
  while (event != XmlPullParser.END_DOCUMENT) {
    when (event) {
      XmlPullParser.START_TAG -> {
        val tag = parser.name
        currentTag = tag
        when (tag) {
          "device" -> deviceDepth++
          "service" -> if (deviceDepth == 1) {
            inService = true
            serviceType = null
            serviceControl = null
          }
        }
      }

      XmlPullParser.TEXT -> {
        val text = parser.text?.trim().orEmpty()
        if (text.isNotEmpty()) {
          when (currentTag) {
            "friendlyName" -> if (deviceDepth == 1 && !inService) friendlyName = text
            "UDN" -> if (deviceDepth == 1 && !inService) udn = text
            "manufacturer" -> if (deviceDepth == 1 && !inService) manufacturer = text
            "modelName" -> if (deviceDepth == 1 && !inService) modelName = text
            "serviceType" -> if (inService) serviceType = text
            "controlURL" -> if (inService) serviceControl = text
          }
        }
      }

      XmlPullParser.END_TAG -> {
        when (parser.name) {
          "service" -> if (inService) {
            val type = serviceType.orEmpty()
            val control = serviceControl
            if (control != null) {
              if (type.contains("AVTransport")) avControl = control
              else if (type.contains("RenderingControl")) renderingControl = control
            }
            inService = false
          }

          "device" -> deviceDepth--
        }
        currentTag = null
      }
    }
    event = parser.next()
  }

  val control = resolve(location, avControl ?: return null) ?: return null
  return Renderer(
    id = udn ?: location,
    name = friendlyName ?: "DLNA renderer",
    manufacturer = manufacturer,
    model = modelName,
    location = location,
    controlUrl = control,
    renderingControlUrl = renderingControl?.let { resolve(location, it) },
  )
}

private fun resolve(base: String, controlUrl: String): String? =
  try {
    URL(URL(base), controlUrl).toString()
  } catch (_: Exception) {
    null
  }

private fun fetchText(url: String): String? {
  var connection: HttpURLConnection? = null
  return try {
    connection = (URL(url).openConnection() as HttpURLConnection).apply {
      connectTimeout = 2500
      readTimeout = 2500
      instanceFollowRedirects = true
      requestMethod = "GET"
      setRequestProperty("Accept", "text/xml, application/xml;q=0.9, */*;q=0.1")
    }
    if (connection.responseCode !in 200..299) return null

    connection.inputStream.bufferedReader(Charsets.UTF_8).use { reader ->
      val builder = StringBuilder()
      val buffer = CharArray(16 * 1024)
      while (builder.length < MAX_DESCRIPTION_BYTES) {
        val read = reader.read(buffer)
        if (read <= 0) break
        builder.append(buffer, 0, read)
      }
      builder.toString()
    }
  } catch (_: Exception) {
    null
  } finally {
    connection?.disconnect()
  }
}
