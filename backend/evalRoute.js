const express = require('express');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const { randomUUID } = require('crypto');
const db = require('./db');

const router = express.Router();

router.post('/token', async (req, res) => {
    const { diet, allergens, city, budget = 500 } = req.body || {};
    const diets = ['veg', 'jain', 'eggetarian', 'nonveg'];

    if (!diets.includes(diet) ||
        !Array.isArray(allergens) ||
        !allergens.every(a => typeof a === 'string') ||
        typeof city !== 'string' || !city.trim() ||
        !Number.isInteger(budget) || budget <= 0) {
        return res.status(400).json({ message: 'Invalid profile' });
    }

    try {
        const email = `eval-${randomUUID()}@example.invalid`;
        const hash = await bcrypt.hash(randomUUID(), 12);

        const result = await db.query(`
            INSERT INTO users
            (email, password_hash, diet, allergens, city, default_budget)
            VALUES ($1, $2, $3, $4, $5, $6)
            RETURNING id
        `, [email, hash, diet,
            allergens.map(a => a.trim().toLowerCase()), city.trim(), budget]);

        const token = jwt.sign({ sub: result.rows[0].id },
            process.env.JWT_SECRET, { expiresIn: '1d' });

        res.json({ token });
    } catch (error) {
        console.error(error.message);
        res.status(500).json({ message: 'Token creation failed' });
    }
});

module.exports = router;