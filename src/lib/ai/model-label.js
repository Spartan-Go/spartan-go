/**
 * The small label under an AI reply (components/message-bubble: ".msg-model ... comes from the routing metadata that
 * arrives with the reply, using the real model name the server reports. Never print what a model says about itself").
 *
 * /api/ask answers { answer, provider, error }, where provider is the route the server actually took, written
 * "<service>:<model>" (src/lib/server/llm.js). The label is the model part of that, and nothing the model wrote.
 */

/**
 * @param {unknown} provider the `provider` field of the /api/ask reply
 * @param {string} [fallback] what to show when the reply names no model
 * @returns {string}
 */
export function modelLabel(provider, fallback = 'AI') {
	if (typeof provider !== 'string') return fallback;
	const model = provider.slice(provider.indexOf(':') + 1).trim();
	// A model id is letters, digits and . _ - / : only; anything else is not a name this app should print.
	return /^[\w.\-/:]{1,48}$/.test(model) ? model : fallback;
}
