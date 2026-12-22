const express = require('express');
const authenticate = require('./authenticate');
const { addToCart, viewCart } = require('./cartService');
const router = express.Router();

router.use(authenticate);

router.get('/', async (req, res) => {
    try {
        res.json(await viewCart(req.userId));
    } catch (error) {
        res.status(500).json({ message: 'Cart lookup failed' });
    }
});

router.post('/add', async (req, res) => {
    try {
        const { dishId, quantity, mode, maxTotal } = req.body || {};
        res.json(await addToCart(req.userId, dishId, quantity, mode, maxTotal));
    } catch (error) {
        res.status(error.status || 500).json({
            message: error.status ? error.message : 'Cart update failed'
        });
    }
});

module.exports = router;