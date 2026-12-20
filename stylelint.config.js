/** Layout uses CSS logical properties only (RTL support for Arabic). */
export default {
	extends: ['stylelint-config-html'],
	rules: {
		'property-disallowed-list': [
			[
				'left',
				'right',
				'float',
				'clear',
				/^margin-(left|right)$/,
				/^padding-(left|right)$/,
				/^border-(left|right)(-.+)?$/,
				/^scroll-(margin|padding)-(left|right)$/
			],
			{ message: 'Use CSS logical properties (inline-start/inline-end).' }
		],
		'declaration-property-value-disallowed-list': [
			{ 'text-align': ['left', 'right'] },
			{ message: 'Use start/end instead of left/right.' }
		]
	}
};
