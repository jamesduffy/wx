/**
 * National Weather Service text is hard-wrapped at about 69 columns. Join those
 * lines while keeping paragraphs and bullet points on their own.
 */
export function reflow(text: string): string {
	return text
		.replace(/\r/g, '')
		.split(/\n[ \t]*\n/)
		.map((paragraph) =>
			paragraph
				.split('\n')
				.map((l) => l.trim())
				.filter(Boolean)
				.reduce((out, line) => (out ? `${out}${/^([*•]|-\s|\.[A-Z])/.test(line) ? '\n' : ' '}${line}` : line), '')
		)
		.filter(Boolean)
		.join('\n\n');
}
