// Access & Property service (Miriam): its own Express app, deployed as its own Lambda.
const express = require('express');
const cors = require('cors');
const errorHandler = require('./shared/errorHandler');

const app = express();
app.use(cors({ origin: process.env.CLIENT_ORIGIN || '*' }));
app.use(express.json());

app.get('/health', (_req, res) => res.json({ ok: true, service: 'access' }));
app.use('/internal', require('./access-property/internal/routes'));

// Public API (goes through API Gateway with the user's JWT).
app.use('/api/auth', require('./access-property/auth/routes'));
app.use('/api', require('./access-property/publicRoutes'));
app.use('/api', (_req, res) => res.status(404).json({ message: 'Route not found' }));

app.use(errorHandler);
module.exports = app;
