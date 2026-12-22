const express = require('express');
const authenticate = require('./authenticate');
const { previewOrder, placeOrder, trackOrder, cancelOrder } = require('./orderService');
const router = express.Router();

router.use(authenticate);

router.post('/preview', async (req, res) => {
    try {
        res.json(await previewOrder(req.userId));
    } catch (error) {
        res.status(error.status || 500).json({
            message: error.status ? error.message : 'Preview failed'
        });
    }
});
router.post('/place', async (req, res) => {
    try {
        const { confirmationId, extraConfirmed } = req.body || {};
        const result = await placeOrder(req.userId, confirmationId, extraConfirmed);
        res.status(result.placed ? 201 : 200).json(result);
    } catch (error) {
        res.status(error.status || 500).json({
            message: error.status ? error.message : 'Order failed'
        });
    }
});
router.get('/:id', async (req, res) => {
    try {
        res.json(await trackOrder(req.userId, req.params.id));
    } catch (error) {
        res.status(error.status || 500).json({
            message: error.status ? error.message : 'Tracking failed'
        });
    }
});

router.post('/:id/cancel', async (req, res) => {
    try {
        res.json(await cancelOrder(req.userId, req.params.id));
    } catch (error) {
        res.status(error.status || 500).json({
            message: error.status ? error.message : 'Cancellation failed'
        });
    }
});

module.exports = router;