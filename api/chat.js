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

    // 1. Ambil daftar model yang diizinkan untuk API key ini dari Groq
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
        error: "Tidak ada model aktif di akun Groq ini. Coba buat API Key baru di console.groq.com."
      });
    }

    // Cek apakah ada lampiran gambar
    const hasImage = messages.some(
      msg => msg.attachment && msg.attachment.mimeType && msg.attachment.mimeType.startsWith("image/")
    );

    // Pilih model Vision secara otomatis jika ada gambar, atau model teks standar
    let selectedModel = availableModels[0];
    if (hasImage) {
      const visionModel = availableModels.find(id => id.includes('vision') || id.includes('llama-3.2') || id.includes('preview'));
      if (visionModel) {
        selectedModel = visionModel;
      }
    }

    // 2. Susun format pesan yang aman dari error tipe data content
    const formattedMessages = messages.map((msg) => {
      const role = msg.role === 'model' ? 'assistant' : (msg.role || 'user');
      let textContent = msg.content || '';

      if (msg.attachment) {
        const { name, mimeType, base64, dataUrl } = msg.attachment;

        // Jika menggunakan model vision dan ada gambar, kirim sebagai array multimodal
        if (hasImage && selectedModel.includes('vision') && mimeType && mimeType.startsWith("image/") && (dataUrl || base64)) {
          const imageUrl = dataUrl || `data:${mimeType};base64,${base64}`;
          return {
            role: role,
            content: [
              { type: "text", text: textContent || "Tolong jelaskan atau analisis gambar ini." },
              { type: "image_url", image_url: { url: imageUrl } }
            ]
          };
        }

        // Jika model teks biasa (atau bukan model vision), ubah lampiran menjadi string deskripsi yang aman
        if (mimeType && mimeType.startsWith("image/")) {
          textContent = `${textContent}\n\n[Pengguna melampirkan gambar: ${name}]`;
        } else if (mimeType && (mimeType.startsWith("text/") || name?.endsWith(".txt") || name?.endsWith(".md")) && base64) {
          try {
            const decodedText = Buffer.from(base64, "base64").toString("utf-8").slice(0, 4000);
            textContent = `${textContent}\n\n[Isi Dokumen "${name}"]:\n${decodedText}`;
          } catch (e) {
            textContent = `${textContent}\n\n[Pengguna melampirkan file: ${name}]`;
          }
        } else if (name) {
          textContent = `${textContent}\n\n[Pengguna melampirkan file: ${name} (${mimeType})]`;
        }
      }

      return {
        role: role,
        content: textContent
      };
    });

    // 3. Tambahkan System Prompt dengan info tanggal & waktu real-time serta aturan Bahasa Indonesia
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

    // 4. Kirim pesan ke Groq API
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
