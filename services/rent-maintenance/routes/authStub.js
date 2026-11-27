const express = require('express');
const controller = require('../controllers/authStubController');

const router = express.Router();
router.post('/login', controller.login);

module.exports = router;
