const express = require('express');
const multer = require('multer');
const cloudinary = require('cloudinary').v2;
const { CloudinaryStorage } = require('multer-storage-cloudinary');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

// ── Cloudinary Config (from ENV vars) ──
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key:    process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

// ── Multer + Cloudinary Storage ──
const storage = new CloudinaryStorage({
  cloudinary,
  params: async (req, file) => {
    const isVideo = file.mimetype.startsWith('video/');
    return {
      folder: 'juantronix',
      resource_type: isVideo ? 'video' : 'image',
      allowed_formats: ['jpg','jpeg','png','gif','webp','mp4','webm','mov'],
      transformation: isVideo ? [] : [{ quality: 'auto', fetch_format: 'auto' }],
    };
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 50 * 1024 * 1024 }, // 50MB
});

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));

// ── API: List media ──
app.get('/api/media', async (req, res) => {
  try {
    const [imgs, vids] = await Promise.all([
      cloudinary.search.expression('folder:juantronix').sort_by('created_at','desc').max_results(100).execute(),
      cloudinary.search.expression('folder:juantronix AND resource_type:video').sort_by('created_at','desc').max_results(50).execute(),
    ]);

    const images = (imgs.resources || []).filter(r => r.resource_type === 'image').map(r => ({
      id: r.public_id,
      url: r.secure_url,
      thumb: cloudinary.url(r.public_id, { width: 400, height: 400, crop: 'fill', quality: 'auto' }),
      type: 'img',
      name: r.public_id.split('/').pop(),
      created: r.created_at,
    }));

    const videos = (vids.resources || []).map(r => ({
      id: r.public_id,
      url: r.secure_url,
      thumb: cloudinary.url(r.public_id, { resource_type: 'video', format: 'jpg', width: 400, height: 400, crop: 'fill' }),
      type: 'vid',
      name: r.public_id.split('/').pop(),
      created: r.created_at,
    }));

    res.json({ ok: true, media: [...images, ...videos].sort((a,b) => new Date(b.created) - new Date(a.created)) });
  } catch (e) {
    console.error(e);
    res.json({ ok: false, msg: e.message, media: [] });
  }
});

// ── API: Upload ──
app.post('/api/upload', (req, res) => {
  const pwd = req.headers['x-upload-password'] || '';
  if (pwd !== (process.env.ADMIN_PASSWORD || 'juantronix2025')) {
    return res.status(401).json({ ok: false, msg: 'Contraseña incorrecta.' });
  }

  upload.array('media', 20)(req, res, (err) => {
    if (err) return res.status(400).json({ ok: false, msg: err.message });
    if (!req.files || req.files.length === 0)
      return res.status(400).json({ ok: false, msg: 'No se recibieron archivos.' });

    const uploaded = req.files.map(f => ({
      id: f.filename,
      url: f.path,
      type: f.mimetype.startsWith('video/') ? 'vid' : 'img',
      name: f.originalname,
    }));

    res.json({ ok: true, msg: `${req.files.length} archivo(s) subido(s) correctamente.`, files: uploaded });
  });
});

// ── API: Delete ──
app.delete('/api/media/:publicId', async (req, res) => {
  const pwd = req.headers['x-upload-password'] || '';
  if (pwd !== (process.env.ADMIN_PASSWORD || 'juantronix2025')) {
    return res.status(401).json({ ok: false, msg: 'Contraseña incorrecta.' });
  }

  try {
    const publicId = decodeURIComponent(req.params.publicId);
    // Try image first, then video
    let result = await cloudinary.uploader.destroy(publicId);
    if (result.result === 'not found') {
      result = await cloudinary.uploader.destroy(publicId, { resource_type: 'video' });
    }
    res.json({ ok: true, msg: 'Archivo eliminado.' });
  } catch (e) {
    res.status(500).json({ ok: false, msg: e.message });
  }
});

// ── Serve index.html for all other routes ──
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => console.log(`Juantronix server running on port ${PORT}`));