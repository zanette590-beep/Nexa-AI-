export default async function handler(req, res) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");

  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed. Gunakan POST." });
  }

  try {
    const body = req.body || {};
    const messages = body.messages || [];

    const apiKey = process.env.GROQ_API_KEY;
    if (!apiKey) {
      return res.status(500).json({ error: "GROQ_API_KEY belum diatur di Vercel." });
    }

    // 1. Cek apakah ada pesan dari user yang melampirkan gambar
    const hasImage = messages.some(
      (msg) => msg.attachment && msg.attachment.mimeType && msg.attachment.mimeType.startsWith("image/")
    );

    // 2. Ambil daftar model yang diizinkan untuk API key ini
    const modelsRes = await fetch('https://api.groq.com/openai/v1/models', {
      headers: { 'Authorization': `Bearer ${apiKey}` }
    });
    const modelsData = await modelsRes.json();

    if (!modelsRes.ok) {
      return res.status(modelsRes.status).json({
        error: `Gagal cek model Groq: ${modelsData.error?.message || JSON.stringify(modelsData)}`
      });
    }

    // Filter model yang tersedia (abaikan model suara/audio)
    const availableModels = (modelsData.data || [])
      .map(m => m.id)
      .filter(id => !id.includes('whisper') && !id.includes('guard') && !id.includes('orpheus'));

    if (availableModels.length === 0) {
      return res.status(403).json({
        error: "Tidak ada model teks yang aktif di akun Groq ini. Coba buat API Key baru di console.groq.com."
      });
    }

    // Pilih model Vision secara otomatis jika ada gambar yang diunggah
    let selectedModel = availableModels[0];
    if (hasImage) {
      const visionModel = availableModels.find(id => id.includes('vision') || id.includes('llama-4') || id.includes('preview'));
      if (visionModel) {
        selectedModel = visionModel;
      }
    }

    // 3. Susun format pesan dengan dukungan lampiran file/gambar
    const formattedMessages = messages.map((msg) => {
      const role = msg.role === 'model' ? 'assistant' : (msg.role || 'user');
      const textContent = msg.content || '';

      if (msg.attachment) {
        const { name, mimeType, base64, dataUrl } = msg.attachment;

        // Jika lampiran berupa GAMBAR -> kirim format multimodal (gambar + teks)
        if (mimeType && mimeType.startsWith("image/") && (dataUrl || base64)) {
          const imageUrl = dataUrl || `data:${mimeType};base64,${base64}`;
          return {
            role: role,
            content: [
              { type: "text", text: textContent || "Tolong jelaskan atau analisis gambar ini." },
              { type: "image_url", image_url: { url: imageUrl } }
            ]
          };
        }

        // Jika lampiran berupa FILE TEKS (.txt, .md, .csv) -> ekstrak isinya
        if (mimeType && (mimeType.startsWith("text/") || name?.endsWith(".txt") || name?.endsWith(".md")) && base64) {
          try {
            const decodedText = Buffer.from(base64, "base64").toString("utf-8").slice(0, 6000);
            return {
              role: role,
              content: `${textContent}\n\n[Isi Dokumen "${name}"]:\n${decodedText}`
            };
          } catch (e) {
            // Abaikan jika gagal decode
          }
        }

        // Untuk file biner / dokumen lain seperti PDF
        return {
          role: role,
          content: `${textContent}\n\n[Pengguna melampirkan file: ${name} (${mimeType}). Bantu pengguna berdasarkan konteks pesan ini.]`
        };
      }

      return {
        role: role,
        content: textContent
      };
    });

    // 4. Tambahkan System Prompt dengan info tanggal & waktu real-time
    if (!formattedMessages.some(m => m.role === 'system')) {
      const todayDate = new Date().toLocaleDateString('id-ID', {
        weekday: 'long',
        year: 'numeric',
        month: 'long',
        day: 'numeric'
      });

      const nowTime = new Date().toLocaleTimeString('id-ID', {
        timeZone: 'Asia/Jakarta',
        hour: '2-digit',
        minute: '2-digit'
      });

      formattedMessages.unshift({
        role: 'system',
        content: `Kamu adalah Nexa AI, asisten virtual cerdas buatan Indonesia. Waktu saat ini adalah hari ${todayDate}, pukul ${nowTime} WIB. ATURAN UTAMA: Kamu WAJIB menjawab SELURUHNYA menggunakan Bahasa Indonesia yang baik, natural, ramah, dan santai. DILARANG KERAS menggunakan bahasa lain seperti bahasa Inggris, Vietnam, Arab, atau bahasa asing lainnya dalam keadaan apapun.`
      });
    }

    // 5. Kirim pesan menggunakan model aktif dengan max_tokens yang aman
    const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model: selectedModel,
        messages: formattedMessages,
        temperature: 0.7,
        max_tokens: 800 // Batasan aman agar tidak melewati limit OTPM akun gratis
      })
    });

    const data = await response.json();

    if (!response.ok) {
      return res.status(response.status).json({
        error: `Groq Error (${selectedModel}): ${data.error?.message || JSON.stringify(data)}`
      });
    }

    const reply = data.choices?.[0]?.message?.content || 'Maaf, tidak ada respons.';

    return res.status(200).json({
      reply: reply,
      candidates: [{ content: { parts: [{ text: reply }] } }]
    });

  } catch (error) {
    console.error("Error di API chat:", error);
    return res.status(500).json({ error: "Terjadi kesalahan pada server: " + error.message });
  }
}
