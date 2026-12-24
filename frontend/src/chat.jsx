import { useEffect, useRef, useState } from 'react';
import { api } from './api';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

function DishCards({ tools, onAdd, busy }) {
    const dishes = (tools || []).flatMap(tool => {
        if (tool.name !== 'search_restaurants') return [];
        return (tool.result?.restaurants || []).flatMap(r =>
            r.dishes.map(d => ({ ...d, restaurant: r.name, rating: r.rating }))
        );
    });
    const unique = [...new Map(dishes.map(d => [d.dish_id, d])).values()].slice(0, 3);
    if (!unique.length) return null;

    return (
        <div className="dish-results">
            <span className="eyebrow">VERIFIED CATALOG MATCHES</span>
            <div className="dish-grid">
                {unique.map(d => (
                    <article className="dish-card" key={d.dish_id}>
                        <div className="dish-top">
                            <span className={`diet-tag ${d.veg_type}`}>{d.veg_type}</span>
                            <span>★ {d.rating}</span>
                        </div>
                        <h4>{d.name}</h4>
                        <small>{d.restaurant}</small>
                        <p>₹{d.price} · {d.etaMinutes} min{d.etaEstimatedFromCity ? ' (est.)' : ''}</p>
                        <small>Contains: {d.allergens.join(', ') || 'No listed allergens'}</small>
                        <button disabled={busy} onClick={() => onAdd(`Add one dish ${d.dish_id} to my cart`)}>
                            + Add to cart
                        </button>
                    </article>
                ))}
            </div>
        </div>
    );
}

export default function Chat({ token, profile, onLogout, onSettings }) {
    const [messages, setMessages] = useState([
        { role: 'assistant', text: 'Hi! I’m Twiggy Genie. What would you like to eat today?' }
    ]);
    const [input, setInput] = useState('');
    const [cart, setCart] = useState({ items: [], total: 0 });
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [pending, setPending] = useState(false);
    const sending = useRef(false);
    const bottom = useRef(null);

    useEffect(() => {
        api('/api/cart', { token })
            .then(setCart)
            .catch(err => setError(err.message));
    }, [token]);

    useEffect(() => {
        bottom.current?.scrollIntoView({ behavior: 'smooth' });
    }, [messages]);

    async function send(text) {
        text = text.trim();
        if (!text || sending.current) return;
        sending.current = true;
        setBusy(true);
        setError('');
        setPending(false);
        setInput('');
        setMessages(prev => [...prev, { role: 'user', text }]);

        try {
            const result = await api('/api/genie/chat', {
                method: 'POST',
                body: { message: text },
                token
            });
            setMessages(prev => [...prev, {
                role: 'assistant',
                text: result.reply,
                tools: result.toolCalls || []
            }]);
            setPending(/reply yes/i.test(result.reply));
        } catch (err) {
            setError(err.message);
        } finally {
            try {
                setCart(await api('/api/cart', { token }));
            } catch (err) {
                setError(err.message);
            }
            sending.current = false;
            setBusy(false);
        }
    }

    return (
        <div className="dashboard">
            <header className="topbar">
                <h1>🍽️ Twiggy Genie</h1>
                <span>{profile.city} · {profile.diet}</span>
                <div className="header-actions">
                    <button className="settings-button" onClick={onSettings} disabled={busy}>
                        ⚙ Profile Settings
                    </button>
                    <button onClick={onLogout}>Logout</button>
                </div>
            </header>

            <div className="workspace">
                <section className="chat-panel">
                    <div className="chat-hero">
                        <span className="eyebrow">YOUR AI FOOD CONCIERGE</span>
                        <h2>What are you craving today?</h2>
                        <p>Discover meals that fit your taste, dietary needs and budget.</p>
                        <span className="powered">✦ Powered by MCP · Simulated orders</span>
                    </div>

                    <div className="suggestions">
                        {['Find food under ₹250', 'Suggest a spicy dinner', 'Show my cart'].map(text => (
                            <button key={text} disabled={busy} onClick={() => send(text)}>
                                {text}
                            </button>
                        ))}
                    </div>

                    <div className="messages" aria-live="polite">
                        {messages.map((m, i) => (
                            <article className={`message ${m.role}`} key={i}>
                                <strong>{m.role === 'user' ? 'You' : 'Genie'}</strong>
                                {m.role === 'assistant' ? (
                                    <div className="formatted-message">
                                        <Markdown remarkPlugins={[remarkGfm]} skipHtml disallowedElements={['img', 'a']} unwrapDisallowed>
                                            {m.text}
                                        </Markdown>
                                    </div>
                                ) : <p>{m.text}</p>}

                                <DishCards tools={m.tools} onAdd={send} busy={busy} />

                                {m.tools?.length > 0 && (
                                    <details>
                                        <summary>MCP tools used ({m.tools.length})</summary>
                                        {m.tools.map((tool, j) => (
                                            <div key={j} className="tool-call">
                                                <strong>{tool.name}</strong>
                                                <pre>{JSON.stringify(tool.name === 'place_order' ? {} : tool.arguments, null, 2)}</pre>
                                            </div>
                                        ))}
                                    </details>
                                )}
                            </article>
                        ))}
                        {busy && <p>Genie is thinking…</p>}
                        <div ref={bottom} />
                    </div>

                    {error && <p className="error">{error}</p>}
                    {pending && (
                        <button onClick={() => send('yes')} disabled={busy}>
                            Confirm simulated order
                        </button>
                    )}

                    <form className="chat-input" onSubmit={e => {
                        e.preventDefault();
                        send(input);
                    }}>
                        <input value={input} onChange={e => setInput(e.target.value)} placeholder="Ask Genie anything about food..." />
                        <button disabled={busy || !input.trim()}>Send</button>
                    </form>
                </section>

                <aside className="cart-panel">
                    <h2>🛒 Your cart</h2>
                    <p>Budget: ₹{profile.default_budget}</p>
                    <div className="budget-meter">
                        <div style={{ width: `${Math.min(100, cart.total / profile.default_budget * 100)}%` }} />
                    </div>
                    <small className="budget-left">₹{Math.max(0, profile.default_budget - cart.total)} remaining</small>
                    <p>Allergies: {profile.allergens.join(', ') || 'None'}</p>
                    {cart.items.length === 0 ? <p>Your cart is empty.</p> : cart.items.map(item => (
                        <div className="cart-item" key={item.dish_id}>
                            <strong>{item.name}</strong>
                            <p>{item.quantity} × ₹{item.price} = ₹{item.quantity * item.price}</p>
                            <button disabled={busy} onClick={() => send(`Remove dish ${item.dish_id} from my cart`)}>Remove</button>
                        </div>
                    ))}
                    <h3>Total: ₹{cart.total}</h3>
                    <button disabled={busy || !cart.items.length} onClick={() => send('checkout')}>
                        Checkout
                    </button>
                    <small>All orders are simulated.</small>
                </aside>
            </div>
        </div>
    );
}