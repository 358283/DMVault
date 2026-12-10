import type { Config } from 'dompurify';

const FORBIDDEN_TAGS = [
	'script',
	'style',
	'iframe',
	'frame',
	'frameset',
	'object',
	'embed',
	'applet',
	'form',
	'input',
	'textarea',
	'select',
	'button',
	'meta',
	'base',
	'link',
	'foreignobject'
];

const FORBIDDEN_ATTRS = ['srcdoc', 'formaction', 'xlink:href'];

const SAFE_SRC_REGEXP =
	/^(?:blob:|https?:\/\/|data:image\/(?:png|jpe?g|gif|webp|bmp);base64,[a-z0-9+/=]+$)/i;
const SAFE_HREF_REGEXP = /^(?:https?:|mailto:|#)/i;

// Allowlist passed to DOMPurify; `afterSanitizeAttributes` enforces strict per-attribute checks on `src` and `href`.
const SAFE_URI_REGEXP =
	/^(?:(?:https?|mailto):|blob:|data:image\/(?:png|jpe?g|gif|webp|bmp);base64,[a-z0-9+/=]+$|#)/i;

let hooksConfigured = false;

async function getPurifier() {
	const { default: createDOMPurify } = await import('dompurify');
	const purifier =
		typeof createDOMPurify === 'function' && typeof window !== 'undefined'
			? (createDOMPurify as unknown as (w: Window) => typeof createDOMPurify)(window)
			: createDOMPurify;

	if (!hooksConfigured) {
		purifier.addHook('afterSanitizeAttributes', (node) => {
			if (node.hasAttribute('src')) {
				const src = (node.getAttribute('src') ?? '').trim();
				if (!SAFE_SRC_REGEXP.test(src)) {
					node.removeAttribute('src');
				}
			}
			if (node.hasAttribute('href')) {
				const href = (node.getAttribute('href') ?? '').trim();
				const tag = node.tagName.toLowerCase();
				if (tag === 'image') {
					if (!SAFE_SRC_REGEXP.test(href)) node.removeAttribute('href');
				} else if (!SAFE_HREF_REGEXP.test(href)) {
					node.removeAttribute('href');
				} else if (tag === 'a') {
					node.setAttribute('target', '_blank');
					node.setAttribute('rel', 'noopener noreferrer');
				}
			}
		});
		hooksConfigured = true;
	}
	return purifier;
}

export async function sanitizeDocumentHtml(dirtyHtml: string): Promise<string> {
	const purifier = await getPurifier();
	const config: Config = {
		USE_PROFILES: { html: true },
		FORBID_TAGS: FORBIDDEN_TAGS,
		FORBID_ATTR: FORBIDDEN_ATTRS,
		ALLOWED_URI_REGEXP: SAFE_URI_REGEXP
	};
	return purifier.sanitize(dirtyHtml, config);
}

export async function sanitizeDocumentFragment(dirtyHtml: string): Promise<DocumentFragment> {
	const purifier = await getPurifier();
	const config: Config = {
		USE_PROFILES: { html: true },
		FORBID_TAGS: FORBIDDEN_TAGS,
		FORBID_ATTR: FORBIDDEN_ATTRS,
		ALLOWED_URI_REGEXP: SAFE_URI_REGEXP,
		RETURN_DOM_FRAGMENT: true
	};
	return purifier.sanitize(dirtyHtml, config) as unknown as DocumentFragment;
}

export async function sanitizeSvgMarkup(dirtySvg: string): Promise<string> {
	const purifier = await getPurifier();
	const config: Config = {
		USE_PROFILES: { svg: true, svgFilters: true },
		FORBID_TAGS: FORBIDDEN_TAGS,
		FORBID_ATTR: FORBIDDEN_ATTRS,
		ALLOWED_URI_REGEXP: SAFE_URI_REGEXP
	};
	return purifier.sanitize(dirtySvg, config);
}

export async function sanitizeSvgFragment(dirtySvg: string): Promise<DocumentFragment> {
	const purifier = await getPurifier();
	const config: Config = {
		USE_PROFILES: { svg: true, svgFilters: true },
		FORBID_TAGS: FORBIDDEN_TAGS,
		FORBID_ATTR: FORBIDDEN_ATTRS,
		ALLOWED_URI_REGEXP: SAFE_URI_REGEXP,
		RETURN_DOM_FRAGMENT: true
	};
	return purifier.sanitize(dirtySvg, config) as unknown as DocumentFragment;
}
