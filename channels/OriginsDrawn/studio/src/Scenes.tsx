import React from 'react';
import {AbsoluteFill, Easing, interpolate, useCurrentFrame, useVideoConfig} from 'remotion';
import {STYLES, StyleDefs, StyleId, StyleProvider, Texture, usePaint, useStyleId} from './styles';
import {You, YOU_AGES} from './You';

const W = 1920;
const H = 1080;

// ---------- shared pieces ----------

const Label: React.FC<{children: React.ReactNode; size?: number; style?: React.CSSProperties}> = ({children, size = 34, style}) => {
	const id = useStyleId();
	const s = STYLES[id];
	const base: React.CSSProperties = {fontFamily: s.font, fontSize: size, color: s.text, lineHeight: 1.15};
	if (id === 'paper') {
		Object.assign(base, {
			background: '#FFFDF6',
			padding: '10px 22px',
			boxShadow: '3px 5px 6px rgba(58,46,37,0.3)',
			transform: 'rotate(-1.5deg)',
			fontWeight: 700,
			letterSpacing: 1,
		});
	} else if (id === 'chalk') {
		Object.assign(base, {
			textShadow: '0 0 2px rgba(243,239,230,0.6)',
			letterSpacing: 2,
			fontWeight: 700,
			opacity: 0.92,
		});
	} else {
		Object.assign(base, {
			fontWeight: 900,
			letterSpacing: 1,
			textShadow: '4px 3px 0 rgba(255,72,176,0.55)',
			textTransform: 'uppercase',
		});
	}
	return <div style={{...base, ...style}}>{children}</div>;
};

const Bubble: React.FC<{text: string; x: number; y: number; progress: number}> = ({text, x, y, progress}) => {
	const id = useStyleId();
	const s = STYLES[id];
	const scale = interpolate(progress, [0, 1], [0.6, 1]);
	const common: React.CSSProperties = {
		position: 'absolute',
		left: x,
		top: y,
		maxWidth: 520,
		fontFamily: s.font,
		fontSize: 36,
		padding: '22px 30px',
		opacity: progress,
		transform: `scale(${scale})`,
		transformOrigin: 'bottom left',
	};
	const look: React.CSSProperties =
		id === 'paper'
			? {background: '#FFFDF6', color: s.text, borderRadius: 26, boxShadow: '4px 6px 8px rgba(58,46,37,0.3)'}
			: id === 'chalk'
				? {border: '3px solid #F3EFE6', color: '#F3EFE6', borderRadius: 30, textShadow: '0 0 2px rgba(243,239,230,0.6)'}
				: {background: '#FFD100', color: '#0078BF', fontWeight: 800, mixBlendMode: 'multiply', boxShadow: '6px 4px 0 rgba(255,72,176,0.6)'};
	return <div style={{...common, ...look}}>{text}</div>;
};

const money = (n: number) => '$' + Math.round(n).toLocaleString('en-US');

// ---------- backgrounds ----------

const Office: React.FC = () => {
	const id = useStyleId();
	const p = usePaint();
	if (id === 'chalk') {
		return (
			<g>
				<line x1={0} y1={860} x2={W} y2={860} {...(p('paper', {line: true, width: 4}) as object)} />
				<rect x={1180} y={180} width={420} height={300} {...(p('cool', {line: true, width: 4}) as object)} />
				<line x1={1390} y1={180} x2={1390} y2={480} {...(p('cool', {line: true, width: 3}) as object)} />
				<line x1={1180} y1={330} x2={1600} y2={330} {...(p('cool', {line: true, width: 3}) as object)} />
				<rect x={1000} y={640} width={560} height={30} {...(p('paper', {line: true, width: 4}) as object)} />
				<line x1={1040} y1={670} x2={1040} y2={860} {...(p('paper', {line: true, width: 4}) as object)} />
				<line x1={1520} y1={670} x2={1520} y2={860} {...(p('paper', {line: true, width: 4}) as object)} />
			</g>
		);
	}
	return (
		<g>
			<rect x={0} y={860} width={W} height={H - 860} {...(p('gray') as object)} />
			<rect x={1180} y={180} width={420} height={300} {...(p('cool') as object)} />
			<rect x={1386} y={180} width={10} height={300} {...(p('paper') as object)} />
			<rect x={1180} y={326} width={420} height={10} {...(p('paper') as object)} />
			<rect x={1000} y={640} width={560} height={34} rx={4} {...(p('warm') as object)} />
			<rect x={1030} y={672} width={26} height={188} {...(p('warm') as object)} />
			<rect x={1504} y={672} width={26} height={188} {...(p('warm') as object)} />
			<rect x={1300} y={600} width={90} height={44} rx={4} {...(p('paper') as object)} />
		</g>
	);
};

const Frame: React.FC<{style: StyleId; children: React.ReactNode}> = ({style, children}) => (
	<StyleProvider value={style}>
		<AbsoluteFill style={{backgroundColor: STYLES[style].bg}}>{children}</AbsoluteFill>
	</StyleProvider>
);

// ---------- character sheet (still) ----------

export const Sheet: React.FC<{style: StyleId}> = ({style}) => {
	const s = STYLES[style];
	const xs = [230, 560, 920, 1290, 1660];
	const scales = [1.55, 1.45, 1.42, 1.42, 1.42];
	const expr = ['angry', 'smile', 'neutral', 'worried', 'smile'] as const;
	return (
		<Frame style={style}>
			<svg width={W} height={H} style={{position: 'absolute'}}>
				<StyleDefs />
				<g filter={style === 'riso' ? 'url(#riso-offset)' : undefined}>
					{YOU_AGES.map((age, i) => (
						<You key={age} age={age} x={xs[i]} y={860} scale={scales[i]} expression={expr[i]} />
					))}
				</g>
			</svg>
			{YOU_AGES.map((age, i) => (
				<div key={age} style={{position: 'absolute', left: xs[i] - 110, width: 220, top: 905, display: 'flex', justifyContent: 'center'}}>
					<Label size={36}>AGE {age}</Label>
				</div>
			))}
			<div style={{position: 'absolute', left: 80, top: 60}}>
				<Label size={56}>OriginsDrawn · "You"</Label>
				<div style={{height: 18}} />
				<Label size={30} style={{opacity: 0.85}}>
					{s.name} — {s.tagline}
				</Label>
			</div>
			<Texture width={W} height={H} />
		</Frame>
	);
};

// ---------- 8-second test clip ----------
// 0.0–1.5 s  chapter title card
// 1.5–5.0 s  age 24 at the office with the form, slow push-in, age/place tag, speech bubble
// 5.0–8.0 s  split screen: You vs Other You at 25, counters

const TitleCard: React.FC<{frame: number}> = ({frame}) => {
	const id = useStyleId();
	const s = STYLES[id];
	const inP = interpolate(frame, [0, 14], [0, 1], {extrapolateRight: 'clamp', easing: Easing.out(Easing.cubic)});
	const outP = interpolate(frame, [36, 45], [1, 0], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
	const reveal = id === 'chalk' ? interpolate(frame, [0, 26], [0, 100], {extrapolateRight: 'clamp'}) : 100;
	return (
		<AbsoluteFill style={{justifyContent: 'center', alignItems: 'center', opacity: outP}}>
			<div
				style={{
					transform: id === 'paper' ? `translateY(${(1 - inP) * -500}px) rotate(-2deg)` : `scale(${0.9 + inP * 0.1})`,
					opacity: id === 'paper' ? 1 : inP,
					clipPath: `inset(0 ${100 - reveal}% 0 0)`,
					textAlign: 'center',
					...(id === 'paper' ? {background: '#FFFDF6', padding: '40px 90px', boxShadow: '6px 10px 14px rgba(58,46,37,0.35)'} : {}),
				}}
			>
				<div
					style={{
						fontFamily: s.titleFont,
						fontWeight: id === 'chalk' ? 700 : 900,
						fontSize: 150,
						color: id === 'riso' ? '#0078BF' : s.text,
						letterSpacing: id === 'chalk' ? 10 : 4,
						textShadow: id === 'riso' ? '9px 6px 0 rgba(255,72,176,0.6)' : id === 'chalk' ? '0 0 3px rgba(243,239,230,0.6)' : 'none',
					}}
				>
					THE FORM
				</div>
				<div style={{fontFamily: s.font, fontSize: 44, color: id === 'riso' ? '#FF48B0' : s.text, marginTop: 10, letterSpacing: 4, fontWeight: 700}}>
					AGE 24 · COLUMBUS, OHIO
				</div>
			</div>
		</AbsoluteFill>
	);
};

export const TestClip: React.FC<{style: StyleId}> = ({style}) => {
	const frame = useCurrentFrame();
	const {fps} = useVideoConfig();
	const id = style;

	// --- office scene ---
	const officeF = frame - 45;
	const push = interpolate(officeF, [0, 105], [1, 1.12], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
	const pan = interpolate(officeF, [0, 105], [0, -60], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
	const officeIn = interpolate(officeF, [0, 10], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
	const bubbleP = interpolate(officeF, [30, 42], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
	const blink = officeF > 60 && officeF < 64;

	// --- split scene ---
	const splitF = frame - 150;
	const splitIn = interpolate(splitF, [0, 12], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.out(Easing.cubic)});
	const count = interpolate(splitF, [12, 72], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.inOut(Easing.cubic)});
	const drift = interpolate(splitF, [0, 90], [0, 24], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});

	return (
		<Frame style={style}>
			{frame < 45 ? <TitleCard frame={frame} /> : null}

			{frame >= 45 && frame < 150 ? (
				<AbsoluteFill style={{opacity: officeIn}}>
					<svg width={W} height={H} style={{position: 'absolute'}}>
						<StyleDefs />
						<g transform={`translate(${W / 2 + pan},${H / 2}) scale(${push}) translate(${-W / 2},${-H / 2})`}>
							<Office />
							<g filter={id === 'riso' ? 'url(#riso-offset)' : undefined}>
								<You age={24} x={760} y={860} scale={1.45} holding expression="smile" blink={blink} />
							</g>
						</g>
					</svg>
					<Bubble text="I'll just save whatever's left at the end of the month." x={300} y={150} progress={bubbleP} />
					<div style={{position: 'absolute', left: 70, bottom: 60}}>
						<Label size={40}>AGE 24 · COLUMBUS, OHIO</Label>
					</div>
				</AbsoluteFill>
			) : null}

			{frame >= 150 ? (
				<AbsoluteFill>
					<svg width={W} height={H} style={{position: 'absolute'}}>
						<StyleDefs />
						<g transform={`translate(${-W / 2 * (1 - splitIn)},0)`}>
							<SplitHalf side="left" drift={drift} />
						</g>
						<g transform={`translate(${(W / 2) * (1 - splitIn)},0)`}>
							<SplitHalf side="right" drift={-drift} />
						</g>
					</svg>
					<div style={{position: 'absolute', left: 0, width: W / 2, top: 70, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16}}>
						<Label size={52}>YOU</Label>
						<Label size={64}>{money(620 * count)}</Label>
					</div>
					<div style={{position: 'absolute', left: W / 2, width: W / 2, top: 70, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16}}>
						<Label size={52}>OTHER YOU</Label>
						<Label size={64}>{money(4957 * count)}</Label>
					</div>
					<div style={{position: 'absolute', left: 0, right: 0, bottom: 50, display: 'flex', justifyContent: 'center'}}>
						<Label size={38}>AGE 25</Label>
					</div>
				</AbsoluteFill>
			) : null}

			<Texture width={W} height={H} />
			<div style={{position: 'absolute', right: 30, top: 24, opacity: 0.5}}>
				<span style={{fontFamily: 'Inter', fontSize: 22, color: id === 'chalk' ? '#F3EFE6' : '#3A2E25'}}>
					{STYLES[style].name} · test {(frame / fps).toFixed(1)}s
				</span>
			</div>
		</Frame>
	);
};

const SplitHalf: React.FC<{side: 'left' | 'right'; drift: number}> = ({side, drift}) => {
	const id = useStyleId();
	const p = usePaint();
	const x0 = side === 'left' ? 0 : W / 2;
	const role = side === 'left' ? 'warm' : 'cool';
	return (
		<g>
			{id === 'chalk' ? (
				<>
					<rect x={x0 + 20} y={20} width={W / 2 - 40} height={H - 40} rx={8} {...(p(role, {line: true, width: 4}) as object)} />
				</>
			) : (
				<rect x={x0} y={0} width={W / 2} height={H} {...(p(role) as object)} opacity={id === 'paper' ? 0.55 : 0.6} />
			)}
			{side === 'right' && id !== 'chalk' ? <rect x={W / 2 - 6} y={0} width={12} height={H} {...(p('paper') as object)} /> : null}
			<g filter={id === 'riso' ? 'url(#riso-offset)' : undefined}>
				<You age={24} x={x0 + W / 4 + drift} y={900} scale={1.35} expression={side === 'left' ? 'neutral' : 'smile'} />
			</g>
		</g>
	);
};
