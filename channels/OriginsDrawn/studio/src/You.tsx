import React from 'react';
import {Role, usePaint} from './styles';

// "You", the OriginsDrawn main character, drawn in code at any age.
// Anchors that never change, from age 0 to 65:
//   - the cowlick: one curl of hair sticking up at the crown
//   - big round ears
//   - mustard yellow on the top half of the outfit, in every age
// The Other You is the same drawing; only the scene around him differs.

export type Expression = 'neutral' | 'smile' | 'angry' | 'worried';
export type AgeKey = 0 | 7 | 24 | 45 | 65;

type Build = {
	headR: number;
	headY: number; // head centre, feet at y = 0
	headX: number; // stoop
	torsoTop: number;
	torsoBottom: number;
	torsoW: number;
	hair: 'tuft' | 'kid' | 'full' | 'receding' | 'thin';
	hairRole: Role;
	templeRole?: Role;
	glasses: boolean;
	outfit: 'onesie' | 'tee' | 'shirt' | 'sweater' | 'cardigan';
};

const BUILDS: Record<AgeKey, Build> = {
	0: {headR: 50, headY: -122, headX: 0, torsoTop: -80, torsoBottom: -14, torsoW: 86, hair: 'tuft', hairRole: 'hairBrown', glasses: false, outfit: 'onesie'},
	7: {headR: 40, headY: -212, headX: 0, torsoTop: -170, torsoBottom: -92, torsoW: 64, hair: 'kid', hairRole: 'hairBrown', glasses: false, outfit: 'tee'},
	24: {headR: 34, headY: -346, headX: 0, torsoTop: -308, torsoBottom: -192, torsoW: 80, hair: 'full', hairRole: 'hairBrown', glasses: false, outfit: 'shirt'},
	45: {headR: 35, headY: -344, headX: 0, torsoTop: -306, torsoBottom: -190, torsoW: 98, hair: 'receding', hairRole: 'hairBrown', templeRole: 'hairGray', glasses: true, outfit: 'sweater'},
	65: {headR: 34, headY: -330, headX: 10, torsoTop: -294, torsoBottom: -184, torsoW: 88, hair: 'thin', hairRole: 'hairWhite', glasses: true, outfit: 'cardigan'},
};

export const YOU_AGES: AgeKey[] = [0, 7, 24, 45, 65];

export const You: React.FC<{
	age: AgeKey;
	x: number;
	y: number;
	scale?: number;
	expression?: Expression;
	holding?: boolean; // right hand holds a sheet of paper
	blink?: boolean;
}> = ({age, x, y, scale = 1, expression = 'neutral', holding = false, blink = false}) => {
	const p = usePaint();
	const b = BUILDS[age];
	const r = b.headR;
	const hx = b.headX;
	const tw = b.torsoW;
	const shoulderY = b.torsoTop + 10;
	const armLen = age === 0 ? 46 : age === 7 ? 70 : 108;
	const armW = age === 0 ? 18 : age === 7 ? 15 : 19;
	const topRole: Role = 'mustard';

	const legs = () => {
		if (age === 0) {
			// sitting baby: legs forward
			return (
				<>
					<rect x={-44} y={-30} width={40} height={30} rx={15} {...(p(topRole) as object)} />
					<rect x={4} y={-30} width={40} height={30} rx={15} {...(p(topRole) as object)} />
					<circle cx={-48} cy={-12} r={12} {...(p('skin') as object)} />
					<circle cx={48} cy={-12} r={12} {...(p('skin') as object)} />
				</>
			);
		}
		if (age === 7) {
			return (
				<>
					<rect x={-24} y={-64} width={18} height={58} rx={8} {...(p('skin') as object)} />
					<rect x={6} y={-64} width={18} height={58} rx={8} {...(p('skin') as object)} />
					<rect x={-tw / 2} y={b.torsoBottom - 4} width={tw} height={34} rx={10} {...(p('trousers') as object)} />
					<rect x={-30} y={-12} width={26} height={12} rx={6} {...(p('dark') as object)} />
					<rect x={4} y={-12} width={26} height={12} rx={6} {...(p('dark') as object)} />
				</>
			);
		}
		const legTop = b.torsoBottom - 6;
		return (
			<>
				<rect x={-tw / 2 + 4} y={legTop} width={tw / 2 - 5} height={-legTop - 10} rx={10} {...(p('trousers') as object)} />
				<rect x={1} y={legTop} width={tw / 2 - 5} height={-legTop - 10} rx={10} {...(p('trousers') as object)} />
				<rect x={-tw / 2 - 2} y={-16} width={tw / 2 + 2} height={16} rx={8} {...(p('dark') as object)} />
				<rect x={1} y={-16} width={tw / 2 + 2} height={16} rx={8} {...(p('dark') as object)} />
			</>
		);
	};

	const torso = () => {
		const h = b.torsoBottom - b.torsoTop;
		const belly = age === 45 ? 10 : 0;
		const d = `M ${-tw / 2},${b.torsoTop + 16}
			Q ${-tw / 2},${b.torsoTop} ${-tw / 2 + 16},${b.torsoTop}
			L ${tw / 2 - 16},${b.torsoTop}
			Q ${tw / 2},${b.torsoTop} ${tw / 2},${b.torsoTop + 16}
			L ${tw / 2 + belly},${b.torsoTop + h * 0.7}
			Q ${tw / 2 + belly},${b.torsoBottom} ${tw / 2 - 14},${b.torsoBottom}
			L ${-tw / 2 + 14},${b.torsoBottom}
			Q ${-tw / 2 - belly},${b.torsoBottom} ${-tw / 2 - belly},${b.torsoTop + h * 0.7} Z`;
		return (
			<>
				<path d={d} {...(p(topRole) as object)} />
				{b.outfit === 'shirt' || b.outfit === 'sweater' ? (
					// collar points
					<>
						<path d={`M -14,${b.torsoTop - 2} L 0,${b.torsoTop + 16} L -2,${b.torsoTop - 2} Z`} {...(p('paper') as object)} />
						<path d={`M 14,${b.torsoTop - 2} L 0,${b.torsoTop + 16} L 2,${b.torsoTop - 2} Z`} {...(p('paper') as object)} />
					</>
				) : null}
				{b.outfit === 'shirt' ? (
					// lanyard and badge: he is new at work
					<>
						<path d={`M -12,${b.torsoTop + 2} L 0,${b.torsoTop + 46} L 12,${b.torsoTop + 2}`} {...(p('accent', {line: true, width: 3}) as object)} />
						<rect x={-10} y={b.torsoTop + 44} width={20} height={26} rx={3} {...(p('paper') as object)} />
					</>
				) : null}
				{b.outfit === 'cardigan' ? (
					<>
						<line x1={0} y1={b.torsoTop + 6} x2={0} y2={b.torsoBottom} {...(p('dark', {line: true, width: 2.5}) as object)} />
						{[0.3, 0.5, 0.7].map((t) => (
							<circle key={t} cx={6} cy={b.torsoTop + h * t} r={3.5} {...(p('dark') as object)} />
						))}
					</>
				) : null}
				{b.outfit === 'onesie' ? <circle cx={0} cy={b.torsoTop + 26} r={6} {...(p('paper') as object)} /> : null}
			</>
		);
	};

	const arms = () => {
		const sx = tw / 2 + armW / 2 - 4;
		const hand = (cx: number, cy: number) => <circle cx={cx} cy={cy} r={armW * 0.55} {...(p('skin') as object)} />;
		const left = (
			<g transform={`rotate(${age === 0 ? 28 : 8} ${-sx} ${shoulderY})`}>
				<rect x={-sx - armW / 2} y={shoulderY - 6} width={armW} height={armLen} rx={armW / 2} {...(p(age === 7 ? 'skin' : topRole) as object)} />
				{age === 7 ? <rect x={-sx - armW / 2 - 2} y={shoulderY - 8} width={armW + 4} height={22} rx={8} {...(p(topRole) as object)} /> : null}
				{hand(-sx, shoulderY + armLen - 2)}
			</g>
		);
		const right = holding ? (
			<g>
				<g transform={`rotate(-62 ${sx} ${shoulderY})`}>
					<rect x={sx - armW / 2} y={shoulderY - 6} width={armW} height={armLen * 0.9} rx={armW / 2} {...(p(topRole) as object)} />
				</g>
				{/* the form */}
				<g transform={`translate(${sx + armLen * 0.78},${shoulderY - 30}) rotate(8)`}>
					<rect x={-4} y={-34} width={52} height={68} rx={3} {...(p('paper') as object)} />
					{[-20, -10, 0, 10].map((ly) => (
						<line key={ly} x1={6} y1={ly} x2={38} y2={ly} {...(p('gray', {line: true, width: 2.4}) as object)} />
					))}
					<line x1={6} y1={22} x2={26} y2={22} {...(p('accent', {line: true, width: 3}) as object)} />
				</g>
				{hand(sx + armLen * 0.8, shoulderY - 44)}
			</g>
		) : (
			<g transform={`rotate(${age === 0 ? -28 : -8} ${sx} ${shoulderY})`}>
				<rect x={sx - armW / 2} y={shoulderY - 6} width={armW} height={armLen} rx={armW / 2} {...(p(age === 7 ? 'skin' : topRole) as object)} />
				{age === 7 ? <rect x={sx - armW / 2 - 2} y={shoulderY - 8} width={armW + 4} height={22} rx={8} {...(p(topRole) as object)} /> : null}
				{hand(sx, shoulderY + armLen - 2)}
			</g>
		);
		return (
			<>
				{left}
				{right}
			</>
		);
	};

	const head = () => {
		const cy = b.headY;
		const cx = hx;
		const eyeY = cy - r * 0.02;
		const eyeDx = r * 0.36;
		const browY = eyeY - r * 0.28;
		const brow = (side: -1 | 1) => {
			const x1 = cx + side * (eyeDx - r * 0.16);
			const x2 = cx + side * (eyeDx + r * 0.16);
			const tilt = expression === 'angry' ? r * 0.12 : expression === 'worried' ? -r * 0.1 : 0;
			return <line x1={x1} y1={browY + tilt} x2={x2} y2={browY - tilt * 0.4} {...(p('dark', {line: true, width: Math.max(2.5, r * 0.08)}) as object)} />;
		};
		const mouthY = cy + r * 0.44;
		const mw = r * (age === 0 ? 0.3 : 0.26);
		const mouth =
			expression === 'smile'
				? `M ${cx - mw},${mouthY - 2} Q ${cx},${mouthY + r * 0.2} ${cx + mw},${mouthY - 2}`
				: expression === 'angry'
					? `M ${cx - mw},${mouthY + 6} Q ${cx},${mouthY - r * 0.16} ${cx + mw},${mouthY + 6}`
					: expression === 'worried'
						? `M ${cx - mw},${mouthY + 3} Q ${cx},${mouthY - 4} ${cx + mw},${mouthY + 3}`
						: `M ${cx - mw * 0.8},${mouthY} L ${cx + mw * 0.8},${mouthY}`;

		// hair cap
		const capTop = b.hair === 'receding' ? -r * 1.02 : b.hair === 'thin' ? -r * 1.0 : -r * 1.08;
		const capEdge = b.hair === 'receding' ? -r * 0.55 : b.hair === 'thin' ? -r * 0.62 : -r * 0.38;
		const cap =
			b.hair === 'tuft'
				? null
				: b.hair === 'thin'
					? // bald on top: only side tufts over the ears
						`M ${cx - r * 1.0},${cy + r * 0.12} Q ${cx - r * 1.08},${cy - r * 0.55} ${cx - r * 0.7},${cy - r * 0.72}
						 Q ${cx - r * 0.78},${cy - r * 0.3} ${cx - r * 0.82},${cy + r * 0.12} Z
						 M ${cx + r * 1.0},${cy + r * 0.12} Q ${cx + r * 1.08},${cy - r * 0.55} ${cx + r * 0.7},${cy - r * 0.72}
						 Q ${cx + r * 0.78},${cy - r * 0.3} ${cx + r * 0.82},${cy + r * 0.12} Z`
					: `M ${cx - r * 0.98},${cy + capEdge + r * 0.25}
				   Q ${cx - r * 1.02},${cy + capTop} ${cx},${cy + capTop}
				   Q ${cx + r * 1.02},${cy + capTop} ${cx + r * 0.98},${cy + capEdge + r * 0.25}
				   Q ${cx + r * 0.5},${cy + capEdge - r * 0.12} ${cx + r * 0.05},${cy + capEdge}
				   Q ${cx - r * 0.5},${cy + capEdge + r * 0.1} ${cx - r * 0.98},${cy + capEdge + r * 0.25} Z`;
		// the cowlick: identical shape at every age, scaled to the head
		const k = age === 0 ? 0.8 : 1;
		const cowlick = `M ${cx + r * 0.02},${cy - r * 0.9}
			C ${cx + r * 0.1 * k},${cy - r * 1.48 * k} ${cx + r * 0.62 * k},${cy - r * 1.52 * k} ${cx + r * 0.5 * k},${cy - r * 1.18 * k}
			C ${cx + r * 0.42 * k},${cy - r * 1.0 * k} ${cx + r * 0.22},${cy - r * 1.06} ${cx + r * 0.2},${cy - r * 0.9} Z`;

		return (
			<>
				{/* ears */}
				<circle cx={cx - r * 0.98} cy={cy + r * 0.05} r={r * 0.22} {...(p('skin') as object)} />
				<circle cx={cx + r * 0.98} cy={cy + r * 0.05} r={r * 0.22} {...(p('skin') as object)} />
				<circle cx={cx} cy={cy} r={r} {...(p('skin') as object)} />
				{cap ? <path d={cap} {...(p(b.hairRole) as object)} /> : null}
				{b.templeRole ? (
					<>
						<path d={`M ${cx - r * 0.98},${cy - r * 0.05} Q ${cx - r * 1.0},${cy - r * 0.5} ${cx - r * 0.78},${cy - r * 0.6} L ${cx - r * 0.86},${cy - r * 0.08} Z`} {...(p(b.templeRole) as object)} />
						<path d={`M ${cx + r * 0.98},${cy - r * 0.05} Q ${cx + r * 1.0},${cy - r * 0.5} ${cx + r * 0.78},${cy - r * 0.6} L ${cx + r * 0.86},${cy - r * 0.08} Z`} {...(p(b.templeRole) as object)} />
					</>
				) : null}
				<path d={cowlick} {...(p(b.hairRole) as object)} />
				{/* cheeks */}
				<circle cx={cx - r * 0.55} cy={cy + r * 0.3} r={r * 0.14} {...(p('cheek') as object)} opacity={0.55} />
				<circle cx={cx + r * 0.55} cy={cy + r * 0.3} r={r * 0.14} {...(p('cheek') as object)} opacity={0.55} />
				{/* eyes */}
				{blink ? (
					<>
						<line x1={cx - eyeDx - r * 0.09} y1={eyeY} x2={cx - eyeDx + r * 0.09} y2={eyeY} {...(p('dark', {line: true, width: 3}) as object)} />
						<line x1={cx + eyeDx - r * 0.09} y1={eyeY} x2={cx + eyeDx + r * 0.09} y2={eyeY} {...(p('dark', {line: true, width: 3}) as object)} />
					</>
				) : (
					<>
						<ellipse cx={cx - eyeDx} cy={eyeY} rx={r * 0.08} ry={r * 0.11} {...(p('dark') as object)} />
						<ellipse cx={cx + eyeDx} cy={eyeY} rx={r * 0.08} ry={r * 0.11} {...(p('dark') as object)} />
					</>
				)}
				{expression !== 'neutral' || age >= 45 ? (
					<>
						{brow(-1)}
						{brow(1)}
					</>
				) : null}
				{/* nose */}
				<circle cx={cx + r * 0.04} cy={cy + r * 0.18} r={r * 0.09} {...(p('warm') as object)} />
				<path d={mouth} {...(p('dark', {line: true, width: Math.max(2.5, r * 0.07)}) as object)} />
				{b.glasses ? (
					<>
						<circle cx={cx - eyeDx} cy={eyeY} r={r * 0.22} {...(p('dark', {line: true, width: 2.6}) as object)} />
						<circle cx={cx + eyeDx} cy={eyeY} r={r * 0.22} {...(p('dark', {line: true, width: 2.6}) as object)} />
						<line x1={cx - eyeDx + r * 0.22} y1={eyeY} x2={cx + eyeDx - r * 0.22} y2={eyeY} {...(p('dark', {line: true, width: 2.6}) as object)} />
					</>
				) : null}
			</>
		);
	};

	return (
		<g transform={`translate(${x},${y}) scale(${scale})`}>
			{legs()}
			{arms()}
			{/* neck sits behind the torso so the collar covers it */}
			{age !== 0 ? <rect x={hx - r * 0.28} y={b.headY + r * 0.7} width={r * 0.56} height={r * 0.7} rx={r * 0.2} {...(p('skin') as object)} stroke="none" /> : null}
			{torso()}
			{head()}
		</g>
	);
};
