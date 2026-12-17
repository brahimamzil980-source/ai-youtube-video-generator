import React, {createContext, useContext} from 'react';
import {continueRender, delayRender, staticFile} from 'remotion';

// Patrick Hand (SIL Open Font License, from @fontsource/patrick-hand), close to
// the handwritten captions of the Origins Drawn shorts. Loaded before any frame renders.
if (typeof document !== 'undefined' && typeof FontFace !== 'undefined') {
	const waitForFont = delayRender('Patrick Hand');
	const font = new FontFace('Patrick Hand', `url(${staticFile('fonts/patrick-hand-latin-400-normal.woff2')}) format('woff2')`);
	font
		.load()
		.then(() => {
			document.fonts.add(font);
			continueRender(waitForFont);
		})
		.catch(() => continueRender(waitForFont));
}

export type StyleId = 'paper' | 'chalk' | 'riso' | 'ink';

export type Role =
	| 'skin'
	| 'cheek'
	| 'mustard'
	| 'trousers'
	| 'hairBrown'
	| 'hairGray'
	| 'hairWhite'
	| 'dark'
	| 'paper'
	| 'accent'
	| 'gray'
	| 'warm'
	| 'cool';

type StyleDef = {
	name: string;
	tagline: string;
	bg: string;
	text: string;
	font: string;
	titleFont: string;
	colors: Record<Role, string>;
};

// One entry per test style. None of them uses the comic look of the
// channel the method copies (flat colours, black outlines, simple faces).
export const STYLES: Record<StyleId, StyleDef> = {
	paper: {
		name: 'A · Paper cut-out',
		tagline: 'Layered paper, no outlines, soft shadows',
		bg: '#EDE3CF',
		text: '#3A2E25',
		font: 'Caladea, "Bitstream Charter", serif',
		titleFont: 'Caladea, "Bitstream Charter", serif',
		colors: {
			skin: '#F2C9A0',
			cheek: '#E9A587',
			mustard: '#E3A833',
			trousers: '#5B6C8F',
			hairBrown: '#6B4226',
			hairGray: '#9A9188',
			hairWhite: '#ECE7DD',
			dark: '#2E2A27',
			paper: '#FFFDF6',
			accent: '#C8553D',
			gray: '#B9B2A4',
			warm: '#E9B98F',
			cool: '#8FB3BF',
		},
	},
	chalk: {
		name: 'B · Chalkboard',
		tagline: 'Chalk lines on a dark board, like a lesson',
		bg: '#24312B',
		text: '#F3EFE6',
		font: '"Courier 10 Pitch", "Liberation Mono", monospace',
		titleFont: '"Courier 10 Pitch", "Liberation Mono", monospace',
		colors: {
			skin: '#F3EFE6',
			cheek: '#F29B8F',
			mustard: '#F5D76E',
			trousers: '#A7C7E7',
			hairBrown: '#E8E2D4',
			hairGray: '#E8E2D4',
			hairWhite: '#E8E2D4',
			dark: '#F3EFE6',
			paper: '#F3EFE6',
			accent: '#F29B8F',
			gray: '#B8C2BC',
			warm: '#F5D76E',
			cool: '#A7C7E7',
		},
	},
	riso: {
		name: 'C · Risograph print',
		tagline: 'Three inks, halftone dots, slightly off-register',
		bg: '#F6F1E7',
		text: '#0078BF',
		font: '"Inter Display", Inter, sans-serif',
		titleFont: '"Inter Display", Inter, sans-serif',
		colors: {
			skin: 'url(#riso-pink-light)',
			cheek: '#FF48B0',
			mustard: '#FFD100',
			trousers: '#0078BF',
			hairBrown: 'url(#riso-blue-dense)',
			hairGray: 'url(#riso-blue-light)',
			hairWhite: 'url(#riso-blue-sparse)',
			dark: '#0078BF',
			paper: '#FFFFFF',
			accent: '#FF48B0',
			gray: 'url(#riso-blue-light)',
			warm: 'url(#riso-pink-mid)',
			cool: 'url(#riso-blue-light)',
		},
	},
	// D: the look of the Origins Drawn channel itself, built around Drew.
	// Black ink on cream paper, cross-hatching, light watercolour washes.
	ink: {
		name: 'D · Drew (channel style)',
		tagline: 'Black ink on cream paper, cross-hatching, light watercolour',
		bg: '#F1E9DA',
		text: '#1F1F24',
		font: '"Patrick Hand", "Comic Neue", cursive',
		titleFont: '"Patrick Hand", "Comic Neue", cursive',
		colors: {
			skin: '#FBF4E6',
			cheek: '#EFB9A6',
			mustard: '#34508A',
			trousers: '#34508A',
			hairBrown: '#6B4528',
			hairGray: '#A8A29A',
			hairWhite: '#DAD5CC',
			dark: '#1F1F24',
			paper: '#FBF7EE',
			accent: '#D9534F',
			gray: '#D8CDBB',
			warm: '#C98F57',
			cool: '#BCD6EC',
		},
	},
};


// Colours that get a hatched fill in the ink style: [base, hatch line].
export const INK_HATCH: Partial<Record<Role, [string, string]>> = {
	mustard: ['#34508A', '#6E8FC4'],
	trousers: ['#34508A', '#6E8FC4'],
	hairBrown: ['#6B4528', '#3E2716'],
	warm: ['#C98F57', '#A8703E'],
	cool: ['#BCD6EC', '#93B8DA'],
	gray: ['#D8CDBB', '#BFB29C'],
	accent: ['#D9534F', '#B13A37'],
};

const StyleContext = createContext<StyleId>('paper');
export const StyleProvider = StyleContext.Provider;
export const useStyleId = () => useContext(StyleContext);

export type PaintOpts = {line?: boolean; width?: number; solid?: boolean};

// Mixes colour b into colour a (both #RRGGBB) by amount t, 0..1.
const mixHex = (a: string, b: string, t: number): string => {
	const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
	const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
	return '#' + pa.map((v, i) => Math.round(v + (pb[i] - v) * t).toString(16).padStart(2, '0')).join('');
};

// Turns a colour role into SVG props for the active style.
export const usePaint = () => {
	const id = useStyleId();
	const c = STYLES[id].colors;
	return (role: Role, opts: PaintOpts = {}): React.SVGProps<SVGElement> => {
		const color = c[role];
		if (id === 'paper') {
			if (opts.line) {
				return {fill: 'none', stroke: c.dark, strokeWidth: opts.width ?? 3, strokeLinecap: 'round', strokeLinejoin: 'round'};
			}
			return {fill: color, stroke: 'none', filter: 'url(#paper-cut)'};
		}
		if (id === 'chalk') {
			if (opts.line || role === 'dark') {
				return {
					fill: opts.line ? 'none' : color,
					stroke: color,
					strokeWidth: opts.width ?? 3,
					strokeLinecap: 'round',
					strokeLinejoin: 'round',
					filter: 'url(#chalk)',
				};
			}
			// Opaque fill (colour mixed into the board) so shapes behind do not show through.
			return {
				fill: mixHex(STYLES.chalk.bg, color, opts.solid ? 0.9 : role === 'mustard' ? 0.3 : 0.12),
				stroke: color,
				strokeWidth: opts.width ?? 4,
				strokeLinecap: 'round',
				strokeLinejoin: 'round',
				filter: 'url(#chalk)',
			};
		}
		if (id === 'ink') {
			if (opts.line) {
				return {fill: 'none', stroke: color === c.paper ? c.dark : color, strokeWidth: opts.width ?? 3, strokeLinecap: 'round', strokeLinejoin: 'round', filter: 'url(#ink-rough)'};
			}
			return {
				fill: INK_HATCH[role] ? `url(#ink-hatch-${role})` : color,
				stroke: c.dark,
				strokeWidth: opts.width ?? 3,
				strokeLinejoin: 'round',
				filter: 'url(#ink-rough)',
			};
		}
		// riso
		if (opts.line) {
			return {fill: 'none', stroke: '#0078BF', strokeWidth: opts.width ?? 3, strokeLinecap: 'round', style: {mixBlendMode: 'multiply'}};
		}
		if (role === 'paper') {
			return {fill: '#FFFFFF', stroke: '#0078BF', strokeWidth: 2.5};
		}
		return {fill: color, stroke: 'none', style: {mixBlendMode: 'multiply'}};
	};
};

// Filters, patterns and textures each style needs. Render once per frame.
export const StyleDefs: React.FC = () => {
	const id = useStyleId();
	return (
		<defs>
			{id === 'paper' ? (
				<filter id="paper-cut" x="-20%" y="-20%" width="140%" height="140%">
					<feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed="4" result="noise" />
					<feColorMatrix in="noise" type="matrix" values="0 0 0 0 0.5  0 0 0 0 0.45  0 0 0 0 0.4  0 0 0 0.18 0" result="grain" />
					<feComposite in="grain" in2="SourceGraphic" operator="in" result="grainIn" />
					<feMerge result="textured">
						<feMergeNode in="SourceGraphic" />
						<feMergeNode in="grainIn" />
					</feMerge>
					<feDropShadow in="textured" dx="3" dy="5" stdDeviation="2.5" floodColor="#3A2E25" floodOpacity="0.33" />
				</filter>
			) : null}
			{id === 'chalk' ? (
				<filter id="chalk" x="-10%" y="-10%" width="120%" height="120%">
					<feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="2" seed="7" result="wobble" />
					<feDisplacementMap in="SourceGraphic" in2="wobble" scale="4" xChannelSelector="R" yChannelSelector="G" result="wobbly" />
					<feTurbulence type="fractalNoise" baseFrequency="1.1" numOctaves="1" seed="2" result="dust" />
					<feColorMatrix in="dust" type="matrix" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 -2.6 1.75" result="holes" />
					<feComposite in="wobbly" in2="holes" operator="in" />
				</filter>
			) : null}
			{id === 'ink' ? (
				<>
					<filter id="ink-rough" filterUnits="userSpaceOnUse" x="-3000" y="-3000" width="9000" height="9000">
						<feTurbulence type="fractalNoise" baseFrequency="0.03" numOctaves="2" seed="3" result="wobble" />
						<feDisplacementMap in="SourceGraphic" in2="wobble" scale="2.6" xChannelSelector="R" yChannelSelector="G" />
					</filter>
					<filter id="ink-wash" x="-20%" y="-20%" width="140%" height="140%">
						<feTurbulence type="fractalNoise" baseFrequency="0.012" numOctaves="3" seed="9" result="n" />
						<feDisplacementMap in="SourceGraphic" in2="n" scale="40" xChannelSelector="R" yChannelSelector="G" result="d" />
						<feGaussianBlur in="d" stdDeviation="10" />
					</filter>
					{(Object.keys(INK_HATCH) as Role[]).map((role) => {
						const [base, line] = INK_HATCH[role] as [string, string];
						return (
							<pattern key={role} id={`ink-hatch-${role}`} width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(-35)">
								<rect width="9" height="9" fill={base} />
								<line x1="0" y1="4.5" x2="9" y2="4.5" stroke={line} strokeWidth="1.5" opacity="0.55" />
							</pattern>
						);
					})}
				</>
			) : null}
			{id === 'riso' ? (
				<>
					<pattern id="riso-pink-light" width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(15)">
						<rect width="9" height="9" fill="#FFE3F1" />
						<circle cx="4.5" cy="4.5" r="2.1" fill="#FF48B0" />
					</pattern>
					<pattern id="riso-pink-mid" width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(15)">
						<circle cx="4.5" cy="4.5" r="3.2" fill="#FF48B0" />
					</pattern>
					<pattern id="riso-blue-dense" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
						<rect width="8" height="8" fill="#0078BF" opacity="0.55" />
						<circle cx="4" cy="4" r="3.4" fill="#0078BF" />
					</pattern>
					<pattern id="riso-blue-light" width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
						<circle cx="4.5" cy="4.5" r="2.2" fill="#0078BF" />
					</pattern>
					<pattern id="riso-blue-sparse" width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
						<circle cx="4.5" cy="4.5" r="1.9" fill="#0078BF" />
					</pattern>
					<filter id="riso-offset" x="-10%" y="-10%" width="120%" height="120%">
						<feOffset in="SourceAlpha" dx="5" dy="3" result="off" />
						<feFlood floodColor="#FF48B0" floodOpacity="0.35" />
						<feComposite in2="off" operator="in" result="ghost" />
						<feMerge>
							<feMergeNode in="ghost" />
							<feMergeNode in="SourceGraphic" />
						</feMerge>
					</filter>
				</>
			) : null}
		</defs>
	);
};

// Full-frame texture laid over every frame (paper fibre, chalk dust, riso grain).
export const Texture: React.FC<{width: number; height: number}> = ({width, height}) => {
	const id = useStyleId();
	const cfg = {
		paper: {freq: 0.7, op: 0.16, blend: 'multiply' as const, tint: '0.35 0.28 0.2'},
		chalk: {freq: 0.9, op: 0.1, blend: 'screen' as const, tint: '1 1 1'},
		riso: {freq: 1.3, op: 0.2, blend: 'multiply' as const, tint: '0.2 0.3 0.5'},
		ink: {freq: 0.75, op: 0.12, blend: 'multiply' as const, tint: '0.45 0.38 0.28'},
	}[id];
	const [r, g, b] = cfg.tint.split(' ');
	return (
		<svg width={width} height={height} style={{position: 'absolute', inset: 0, mixBlendMode: cfg.blend, opacity: cfg.op, pointerEvents: 'none'}}>
			<filter id={`tex-${id}`}>
				<feTurbulence type="fractalNoise" baseFrequency={cfg.freq} numOctaves="3" seed="11" />
				<feColorMatrix type="matrix" values={`0 0 0 0 ${r}  0 0 0 0 ${g}  0 0 0 0 ${b}  0 0 0 1.4 -0.2`} />
			</filter>
			<rect width={width} height={height} filter={`url(#tex-${id})`} />
		</svg>
	);
};
