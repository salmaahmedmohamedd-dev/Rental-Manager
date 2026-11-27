const express = require('express');
const controller = require('../controllers/localFilesController');

const router = express.Router();
router.put('/upload', express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: '5mb' }), controller.upload);
router.get('/download', controller.download);

module.exports = router;
