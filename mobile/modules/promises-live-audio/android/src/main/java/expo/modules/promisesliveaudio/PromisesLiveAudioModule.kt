package expo.modules.promisesliveaudio

import android.media.AudioFormat
import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.net.Uri
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.FileOutputStream
import java.nio.ByteOrder
import java.nio.ByteBuffer
import java.util.UUID

// Decode user-selected recordings in the application cache; no network, no
// microphone, no files outside the sandbox. PCM is bounded and written in chunks.
class PromisesLiveAudioModule : Module() {
  private fun downmix(buffer: ByteBuffer, frames: Int, channels: Int): ByteArray {
    val mono = ByteArray(frames * 2)
    repeat(frames) { frame ->
      var sum = 0
      repeat(channels) { sum += buffer.short.toInt() }
      val value = (sum / channels).coerceIn(-32768, 32767)
      mono[frame * 2] = (value and 255).toByte()
      mono[frame * 2 + 1] = (value shr 8).toByte()
    }
    return mono
  }
  override fun definition() = ModuleDefinition {
    Name("PromisesLiveAudio")
    AsyncFunction("decode") { uri: String ->
      val cache = appContext.reactContext?.cacheDir?.canonicalFile ?: error("No cache")
      val url = Uri.parse(uri)
      require(url.scheme == "file")
      val input = File(url.path ?: error("Invalid path")).canonicalFile
      require(input.path.startsWith(cache.path + File.separator) && input.isFile && input.length() in 1..209715200L)
      val out = File(cache, "promises-live-" + UUID.randomUUID() + ".pcm")
      val extractor = MediaExtractor()
      var codec: MediaCodec? = null
      try {
        extractor.setDataSource(input.path)
        val track = (0 until extractor.trackCount).firstOrNull {
          extractor.getTrackFormat(it).getString(MediaFormat.KEY_MIME)?.startsWith("audio/") == true
        } ?: error("Not an audio recording")
        extractor.selectTrack(track)
        val format = extractor.getTrackFormat(track)
        val mime = format.getString(MediaFormat.KEY_MIME) ?: error("Unknown format")
        // WAV/raw PCM tracks need no codec and some Android devices do not
        // expose a decoder for audio/raw. Extract already-decoded 16-bit PCM.
        if (mime == "audio/raw") {
          val rate = format.getInteger(MediaFormat.KEY_SAMPLE_RATE)
          val channels = format.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
          val encoding = if (format.containsKey(MediaFormat.KEY_PCM_ENCODING)) format.getInteger(MediaFormat.KEY_PCM_ENCODING) else AudioFormat.ENCODING_PCM_16BIT
          require(rate in 8000..96000 && channels in 1..8 && encoding == AudioFormat.ENCODING_PCM_16BIT)
          val buffer = ByteBuffer.allocate(1024 * 1024).order(ByteOrder.LITTLE_ENDIAN)
          var written = 0L
          val deadline = System.nanoTime() + 120_000_000_000L
          FileOutputStream(out).use { writer ->
            while (true) {
              check(System.nanoTime() < deadline) { "Decoding timed out" }
              buffer.clear()
              val n = extractor.readSampleData(buffer, 0)
              if (n < 0) break
              require(n > 0 && n <= buffer.capacity() && n % (channels * 2) == 0)
              buffer.position(0)
              buffer.limit(n)
              val mono = downmix(buffer, n / (channels * 2), channels)
              require(written + mono.size <= 209715200L)
              writer.write(mono)
              written += mono.size
              if (!extractor.advance()) break
            }
          }
          require(written > 0)
          return@AsyncFunction mapOf("uri" to Uri.fromFile(out).toString(), "sampleRate" to rate, "byteLength" to written.toDouble())
        }
        val decoder = MediaCodec.createDecoderByType(mime)
        codec = decoder
        format.setInteger(MediaFormat.KEY_PCM_ENCODING, AudioFormat.ENCODING_PCM_16BIT)
        decoder.configure(format, null, null, 0)
        decoder.start()
        var complete = false
        var fed = false
        var sampleRate = 0
        var channels = 0
        var bytes = 0L
        val info = MediaCodec.BufferInfo()
        val deadline = System.nanoTime() + 120_000_000_000L
        FileOutputStream(out).use { writer ->
          while (!complete) {
            check(System.nanoTime() < deadline) { "Decoding timed out" }
            if (!fed) {
              val index = decoder.dequeueInputBuffer(10000L)
              if (index >= 0) {
                val buffer = decoder.getInputBuffer(index) ?: error("Missing input buffer")
                buffer.clear()
                val count = extractor.readSampleData(buffer, 0)
                if (count < 0) {
                  decoder.queueInputBuffer(index, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
                  fed = true
                } else {
                  decoder.queueInputBuffer(index, 0, count, extractor.sampleTime.coerceAtLeast(0), 0)
                  extractor.advance()
                }
              }
            }
            val index = decoder.dequeueOutputBuffer(info, 10000L)
            if (index == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
              val output = decoder.outputFormat
              val newRate = output.getInteger(MediaFormat.KEY_SAMPLE_RATE)
              val newChannels = output.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
              val encoding = if (output.containsKey(MediaFormat.KEY_PCM_ENCODING)) output.getInteger(MediaFormat.KEY_PCM_ENCODING) else AudioFormat.ENCODING_PCM_16BIT
              require(newRate in 8000..96000 && newChannels in 1..8 && encoding == AudioFormat.ENCODING_PCM_16BIT)
              check(bytes == 0L || (sampleRate == newRate && channels == newChannels)) { "Audio format changed" }
              sampleRate = newRate
              channels = newChannels
            } else if (index >= 0) {
              try {
                if (info.size > 0 && (info.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG) == 0) {
                  require(sampleRate in 8000..96000 && channels in 1..8 && info.size % (channels * 2) == 0)
                  val buffer = decoder.getOutputBuffer(index) ?: error("Missing output buffer")
                  buffer.order(ByteOrder.LITTLE_ENDIAN).position(info.offset)
                  buffer.limit(info.offset + info.size)
                  val frames = info.size / (channels * 2)
                  require(bytes + frames * 2L <= 209715200L)
                  val mono = downmix(buffer, frames, channels)
                  writer.write(mono)
                  bytes += mono.size
                }
                if ((info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) complete = true
              } finally { decoder.releaseOutputBuffer(index, false) }
            }
          }
        }
        require(bytes > 0 && sampleRate > 0)
        mapOf("uri" to Uri.fromFile(out).toString(), "sampleRate" to sampleRate, "byteLength" to bytes.toDouble())
      } catch (error: Throwable) {
        out.delete()
        throw error
      } finally {
        try { codec?.stop() } catch (_: Exception) {}
        codec?.release()
        extractor.release()
      }
    }
  }
}
