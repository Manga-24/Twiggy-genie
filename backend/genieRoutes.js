const express = require('express');
const authenticate = require('./authenticate');
const { runGenie } = require('./genieAgent');

const router = express.Router();

router.post('/chat', authenticate, async (req, res) => {
    const { message } = req.body || {};

    if (typeof message !== 'string' || !message.trim() || message.length > 2000) {
        return res.status(400).json({
            message: 'Enter a valid message'
        });
    }

    try {
        const token = req.headers.authorization.slice(7);
        const result = await runGenie(token, message.trim(), req.userId);
        res.json(result);
    } catch (error) {
        console.error('Genie error:', error.status, error.code, error.message);
        res.status(error.status === 429 ? 429 : 500).json({
            message: 'Genie is temporarily unavailable. Please try again.'
        });
    }
});

module.exports = router;