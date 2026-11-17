/**
 * The label under an AI reply (components/message-bubble): "the real model name the server reports", taken from the
 * routing metadata that comes with the reply, never from what a model says about itself.
 */
import { describe, it, expect } from 'vitest';
import { modelLabel } from './model-label.js';

describe('modelLabel', () => {
	it('is the model part of the provider the server reports', () => {
		expect(modelLabel('zai:glm-4.7-flash')).toBe('glm-4.7-flash');
		expect(modelLabel('openrouter:meta-llama/llama-3.3-70b-instruct:free')).toBe(
			'meta-llama/llama-3.3-70b-instruct:free'
		);
		expect(modelLabel('custom:my_model.v2')).toBe('my_model.v2');
	});
	it('takes a bare model name as it is', () => {
		expect(modelLabel('gemma-3')).toBe('gemma-3');
	});
	it('falls back when the reply names no model', () => {
		for (const bad of [undefined, null, '', 42, {}, 'zai:', '  '])
			expect(modelLabel(bad)).toBe('AI');
		expect(modelLabel(null, 'on-device AI')).toBe('on-device AI');
	});
	it('never prints anything that is not shaped like a model id', () => {
		expect(modelLabel('zai:I am a large language model made by')).toBe('AI');
		expect(modelLabel('zai:<script>alert(1)</script>')).toBe('AI');
		expect(modelLabel('zai:' + 'x'.repeat(60))).toBe('AI');
	});
});
