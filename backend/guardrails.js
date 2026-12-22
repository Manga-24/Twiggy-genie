const aliases = {
    peanuts: 'peanut',
    eggs: 'egg',
    milk: 'dairy',
    'tree nuts': 'tree_nut',
    'tree nut': 'tree_nut',
    'tree-nuts': 'tree_nut'
};

function normalizeAllergens(values) {
    return values.flatMap(value => {
        const key = value.trim().toLowerCase();
        if (key === 'nuts') return ['peanut', 'tree_nut'];
        return [aliases[key] || key];
    });
}

function checkDish(user, dish) {
    if (!dish.is_open) {
        return 'Restaurant is closed';
    }

    if (user.city.toLowerCase() !== dish.city.toLowerCase()) {
        return 'Restaurant is outside your city';
    }

    const allowed = {
        veg: ['veg'],
        jain: ['veg'],
        eggetarian: ['veg', 'egg'],
        nonveg: ['veg', 'egg', 'nonveg']
    };

    if (!allowed[user.diet]?.includes(dish.veg_type)) {
        return 'Dish does not match your diet';
    }

    if (user.diet === 'jain' && !dish.jain_friendly) {
        return 'Dish is not Jain-friendly';
    }

    const allergies = normalizeAllergens(user.allergens);
    const ingredients = normalizeAllergens(dish.allergens);

    const known = ['dairy', 'shellfish', 'tree_nut',
        'egg', 'soy', 'peanut', 'gluten'];

    if (allergies.some(a => !known.includes(a))) {
        return 'Cannot verify an unrecognized allergen';
    }

    const unsafe = allergies.find(a => ingredients.includes(a));

    if (unsafe) {
        return `Dish contains your allergen: ${unsafe}`;
    }

    return null;
}

module.exports = { checkDish };