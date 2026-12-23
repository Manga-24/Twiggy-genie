const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
const { StreamableHTTPServerTransport } = require('@modelcontextprotocol/sdk/server/streamableHttp.js');
const { z } = require('zod');
const authenticate = require('./authenticate');
const { viewCart, addToCart } = require('./cartService');
const { findDishes } = require('./searchService');
const { previewOrder, placeOrder, trackOrder, cancelOrder } = require('./orderService');

const searchFilters = {
    query: z.string().optional(),
    cuisine: z.string().optional(),
    vegType: z.enum(['veg', 'egg', 'nonveg']).optional(),
    jainFriendly: z.boolean().optional(),
    maxPrice: z.number().positive().optional(),
    minRating: z.number().min(0).max(5).optional(),
    minSpice: z.number().min(0).max(5).optional(),
    maxSpice: z.number().min(0).max(5).optional(),
    maxEta: z.number().positive().optional()
};

const dishSchema = z.object({
    dish_id: z.string(), name: z.string(), price: z.number(),
    veg_type: z.string(), allergens: z.array(z.string()),
    jain_friendly: z.boolean(), spice_level: z.number(),
    etaMinutes: z.number(), etaEstimatedFromCity: z.boolean()
});

const cartItem = z.object({
    dish_id: z.string(), name: z.string(),
    restaurant_id: z.string(), price: z.number(), quantity: z.number()
});
const cartSchema = {
    items: z.array(cartItem), total: z.number()
};
const orderSchema = z.object({
    id: z.string(), total: z.number(), status: z.string(),
    created_at: z.string()
});

function formatDish(d) {
    return {
        dish_id: d.id, name: d.name, price: d.price,
        veg_type: d.veg_type, allergens: d.allergens,
        jain_friendly: d.jain_friendly, spice_level: d.spice_level,
        etaMinutes: d.etaMinutes,
        etaEstimatedFromCity: d.etaEstimatedFromCity
    };
}

function toolResult(data) {
    const plain = JSON.parse(JSON.stringify(data));
    return {
        content: [{ type: 'text', text: JSON.stringify(plain) }],
        structuredContent: plain
    };
}

function safeTool(fn) {
    return async (args) => {
        try {
            return toolResult(await fn(args));
        } catch (error) {
            console.error(error.message);
            return {
                isError: true,
                content: [{ type: 'text', text: error.status ? error.message : 'Tool failed' }]
            };
        }
    };
}

function createMcpServer(userId) {
    const server = new McpServer({
        name: 'twiggy-genie', version: '1.0.0'
    });

    // 1. Search restaurants
    server.registerTool('search_restaurants', {
        description: 'Find open restaurants matching the user profile and search filters.',
        inputSchema: searchFilters,
        outputSchema: {
            restaurants: z.array(z.object({
                restaurant_id: z.string(), name: z.string(),
                cuisine: z.string(), rating: z.number(),
                dishes: z.array(dishSchema)
            }))
        }
    }, safeTool(async filters => {
        const dishes = await findDishes(userId, filters);
        const grouped = new Map();
        for (const d of dishes) {
            if (!grouped.has(d.restaurant_id)) {
                grouped.set(d.restaurant_id, {
                    restaurant_id: d.restaurant_id,
                    name: d.restaurant_name,
                    cuisine: d.cuisine,
                    rating: d.restaurant_rating,
                    dishes: []
                });
            }
            const restaurant = grouped.get(d.restaurant_id);
            if (restaurant.dishes.length < 5) {
                restaurant.dishes.push(formatDish(d));
            }
        }
        return { restaurants: [...grouped.values()].slice(0, 10) };
    }));

    // 2. Get menu
    server.registerTool('get_menu', {
        description: 'Get menu items matching the authenticated user’s restrictions.',
        inputSchema: { ...searchFilters, restaurantId: z.string() },
        outputSchema: { dishes: z.array(dishSchema) }
    }, safeTool(async filters => ({
        dishes: (await findDishes(userId, filters)).map(formatDish)
    })));

    // 3. Add, update or remove cart items
    server.registerTool('add_to_cart', {
        description: 'Add a dish, set a quantity, or remove it by setting quantity to zero.',
        inputSchema: {
            dishId: z.string(), quantity: z.number().int().min(0).max(99).default(1),
            mode: z.enum(['add', 'set']).default('add'),
            maxTotal: z.number().int().positive().optional()
        },
        outputSchema: cartSchema
    }, safeTool(args => addToCart(userId, args.dishId, args.quantity, args.mode, args.maxTotal)));

    // 4. View cart
    server.registerTool('view_cart', {
        description: 'View the authenticated user’s cart and total price.',
        inputSchema: {}, outputSchema: cartSchema
    }, safeTool(() => viewCart(userId)));

    // 5. Preview order
    server.registerTool('preview_order', {
        description: 'Show the cart preview and generate a short-lived confirmation ID. Ask the user to confirm.',
        inputSchema: {},
        outputSchema: {
            version: z.string(),
            items: z.array(cartItem.omit({ restaurant_id: true })),
            total: z.number(), confirmationId: z.string(),
            expiresAt: z.string(), requiresExtraConfirmation: z.boolean()
        }
    }, safeTool(() => previewOrder(userId)));

    // 6. Place order only after explicit confirmation
    server.registerTool('place_order', {
        description: 'Place a simulated order using a valid preview confirmation ID. Requires explicit user consent. If extra confirmation is required, ask again.',
        inputSchema: {
            confirmationId: z.string(),
            extraConfirmed: z.boolean().default(false)
        },
        outputSchema: {
            placed: z.boolean(), order: orderSchema.optional(),
            requiresExtraConfirmation: z.boolean().optional(),
            confirmationId: z.string().optional(), total: z.number().optional()
        }
    }, safeTool(async args => {
        const result = await placeOrder(userId, args.confirmationId, args.extraConfirmed);
        if (result.order) {
            const { id, total, status, created_at } = result.order;
            result.order = { id, total, status, created_at };
        }
        return result;
    }));

    // 7. Track order
    server.registerTool('track_order', {
        description: 'Track the status of one of the authenticated user’s orders.',
        inputSchema: { orderId: z.string() },
        outputSchema: orderSchema.shape
    }, safeTool(args => trackOrder(userId, args.orderId)));

    // 8. Cancel order
    server.registerTool('cancel_order', {
        description: 'Cancel an order before it goes out for delivery.',
        inputSchema: { orderId: z.string() },
        outputSchema: { id: z.string(), status: z.string(), total: z.number() }
    }, safeTool(args => cancelOrder(userId, args.orderId)));

    return server;
}

function mountMcp(app) {
    app.post('/mcp', authenticate, async (req, res) => {
        const server = createMcpServer(req.userId);
        const transport = new StreamableHTTPServerTransport({
            sessionIdGenerator: undefined, enableJsonResponse: true
        });

        res.on('close', () => server.close().catch(console.error));

        try {
            await server.connect(transport);
            await transport.handleRequest(req, res, req.body);
        } catch (error) {
            console.error(error.message);
            if (!res.headersSent) {
                res.status(500).json({ error: 'MCP request failed' });
            }
        }
    });

    app.get('/mcp', authenticate, (req, res) => {
        res.set('Allow', 'POST').status(405).end();
    });
}

module.exports = { mountMcp };