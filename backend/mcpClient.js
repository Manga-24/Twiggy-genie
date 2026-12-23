const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { StreamableHTTPClientTransport } = require('@modelcontextprotocol/sdk/client/streamableHttp.js');

async function connectMcp(token) {
    const client = new Client({
        name: 'twiggy-genie-agent',
        version: '1.0.0'
    });

    const port = process.env.PORT || 5000;

    const transport = new StreamableHTTPClientTransport(
        new URL(`http://127.0.0.1:${port}/mcp`),
        {
            requestInit: {
                headers: {
                    Authorization: `Bearer ${token}`
                }
            }
        }
    );

    await client.connect(transport);
    return client;
}

module.exports = { connectMcp };