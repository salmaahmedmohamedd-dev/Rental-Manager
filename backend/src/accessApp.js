// Access & Property service (Miriam): its own Express app, deployed as its own Lambda.
const express = require('express');
const cors = require('cors');
const errorHandler = require('./shared/errorHandler');

const app = express();
app.use(cors({ origin: process.env.CLIENT_ORIGIN || '*' }));
app.use(express.json());

app.get('/health', (_req, res) => res.json({ ok: true, service: 'access' }));
app.use('/internal', require('./access-property/internal/routes'));

app.use(errorHandler);
module.exports = app;
