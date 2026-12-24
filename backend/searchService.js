const db = require('./db');
const { checkDish } = require('./guardrails');
const { calculateEta } = require('./eta');

async function findDishes(userId, filters = {}) {
    const userResult = await db.query(
        'SELECT * FROM users WHERE id = $1', [userId]
    );
    const user = userResult.rows[0];
    if (!user) throw new Error('User not found');

    const center = await db.query(`
        SELECT AVG(lat) AS lat, AVG(lng) AS lng
        FROM restaurants WHERE LOWER(city) = LOWER($1)
    `, [user.city]);

    const location = {
        lat: user.lat ?? center.rows[0].lat,
        lng: user.lng ?? center.rows[0].lng
    };
    const estimated = user.lat == null || user.lng == null;

    const result = await db.query(`
        SELECT d.*, r.name AS restaurant_name,
               r.city, r.cuisine, r.lat, r.lng,
               r.rating::float AS restaurant_rating, r.is_open
        FROM dishes d JOIN restaurants r
        ON r.id = d.restaurant_id
        WHERE LOWER(r.city) = LOWER($1) AND r.is_open = true
    `, [user.city]);

    const maxPrice = Math.min(
        user.default_budget,
        filters.maxPrice ?? user.default_budget
    );

    if (location.lat == null || location.lng == null) return [];

    return result.rows.filter(dish => {
        if (checkDish(user, dish)) return false;
        if (dish.price > maxPrice) return false;
        if (filters.restaurantId && dish.restaurant_id !== filters.restaurantId) return false;
        if (filters.cuisine && dish.cuisine.toLowerCase() !== filters.cuisine.toLowerCase()) return false;
        if (filters.vegType && dish.veg_type !== filters.vegType) return false;
        if (filters.jainFriendly && !dish.jain_friendly) return false;
        if (filters.minRating && dish.restaurant_rating < filters.minRating) return false;
        if (filters.minSpice != null && dish.spice_level < filters.minSpice) return false;
        if (filters.maxSpice != null && dish.spice_level > filters.maxSpice) return false;
        if (filters.query) {
            const query = filters.query.toLowerCase().trim();
            const name = dish.name.toLowerCase();
            const restaurant = dish.restaurant_name.toLowerCase();

            const categories = {
                dessert: /gulab jamun|rasmalai|custard|brownie|chikki|ice cream|halwa|kheer/,
                snack: /samosa|pakora|chaat|puri|bhel|momo|spring roll|sandwich|vada|cutlet|fries/,
                rice: /rice|biryani|pulao|khichdi/,
                meal: /biryani|pulao|rice|dal|roti|chapati|paratha|thali|dosa|idli|khichdi|curry|noodles|paneer/,
    lightmeal: /idli|dosa|poha|upma|khichdi|salad|dal|roti|dhokla/,
                drink: /juice|lassi|chai|coffee|tea|soda|shake|buttermilk/
            };

            const aliases = {
                desserts: 'dessert', sweets: 'dessert', sweet: 'dessert',
                snacks: 'snack', 'rice dish': 'rice', 'rice dishes': 'rice',
                drinks: 'drink', beverages: 'drink', beverage: 'drink',
                'freid rice': 'fried rice',lunch: 'meal', dinner: 'meal',
                'main course': 'meal',
                'light lunch': 'lightmeal',
                'light dinner': 'lightmeal',
                'light meal': 'lightmeal'
                };
                const term = aliases[query] || query;
                const matches = categories[term]
                    ? categories[term].test(name)
                    : name.includes(term) || restaurant.includes(term);

                if (!matches) return false;
            }
        return true;
    }).map(dish => ({
        ...dish,
        etaMinutes: calculateEta(dish, location),
        etaEstimatedFromCity: estimated
    })).filter(dish =>
        filters.maxEta == null || dish.etaMinutes <= filters.maxEta
    ).sort((a, b) => Number(b.restaurant_rating) - Number(a.restaurant_rating));
}

module.exports = { findDishes };