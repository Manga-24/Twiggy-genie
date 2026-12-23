async function checkoutFlow(client, state, message, toolCalls) {
    const text = message.trim().toLowerCase().replace(/[.!]+$/, '');
    const yes = /^(yes|yes please|confirm|confirm order|confirm purchase|place order|place the order|proceed|go ahead)$/.test(text);
    const checkout = /^(please )?(checkout|check out|preview (my |the )?order|place (my |the |an )?order|order (this|now|my food)|confirm order)$/.test(text);

    async function call(name, args = {}) {
        toolCalls.push({ name, arguments: args });
        const result = await client.callTool({ name, arguments: args });
        if (result.isError) {
            throw new Error(result.content?.[0]?.text || 'Request failed');
        }
        return result.structuredContent;
    }

    if (yes && state.pending) {
        const pending = state.pending;
        state.pending = null;
        if (Date.now() >= new Date(pending.expiresAt).getTime()) {
            return 'Your confirmation expired. Please request checkout again.';
        }
        try {
            const result = await call('place_order', {
                confirmationId: pending.confirmationId,
                extraConfirmed: pending.extraConfirmed
            });
            if (result.placed && result.order) {
                return `Your simulated order is placed! Order ID: ${result.order.id}. Total: ₹${result.order.total}. Status: ${result.order.status}.`;
            }
            if (result.requiresExtraConfirmation) {
                state.pending = { ...pending, extraConfirmed: true };
                return `Your order is ₹${pending.total}, above ₹2,000. Please reply YES again to confirm this high-value order.`;
            }
            return 'Order was not placed. Please request checkout again.';
        } catch (error) {
            return `Order could not be confirmed: ${error.message}`;
        }
    }

    // Any other message clears the previous approval request.
    state.pending = null;

    if (!checkout) return null;

    try {
        const preview = await call('preview_order');
        if (!preview?.confirmationId || !preview.items?.length) {
            return 'Your cart is empty. Add a dish first.';
        }
        if (state.budget !== null && preview.total > state.budget) {
            return `Your cart exceeds your requested budget of ₹${state.budget}.`;
        }
        state.pending = {
            confirmationId: preview.confirmationId,
            expiresAt: preview.expiresAt,
            total: preview.total,
            extraConfirmed: false
        };
        const items = preview.items.map(item =>
            `${item.name} × ${item.quantity} (₹${item.price} each)`
        ).join('\n');

        return `Order preview:\n${items}\nTotal: ₹${preview.total}\nReply YES to confirm your order. This is a simulated order.`;
    } catch (error) {
        return `Could not preview your order: ${error.message}`;
    }
}

module.exports = { checkoutFlow };