import React from 'react';

// Drew, the Origins Drawn main character, drawn in code to match the channel's
// shorts (reference images in ../reference/). His anchors at every age:
//   - messy dark-brown hair with spikes and bangs
//   - a big pale round face: dot eyes, no nose, no ears
//   - a navy hoodie with a hood, two drawstrings and a front pocket
//   - black stick legs and small cream shoes
// Black ink outline, hatched fills, cream paper. Feet at y = 0.

export type DrewExpression = 'neutral' | 'smile' | 'content' | 'worried' | 'angry' | 'shocked';
export type DrewAge = 0 | 7 | 24 | 45 | 65;
export type DrewPose = 'down' | 'hold' | 'cheer';

const INK = '#1F1F24';
const FACE = '#FBF4E6';
const FACE_SHADE = '#EBD3B6';
const NAVY = '#3F5B8E';
const SHOE = '#F4EEE2';
const STRING = '#F3EEE4';
const MOUTH = '#3B1F1F';
const TONGUE = '#C9746B';

type Hair = {fill: string; strand: string; temple?: string; lift: number; scale: number};
type Build = {
	R: number; // head radius
	headY: number;
	headX: number;
	shoulderY: number;
	hemY: number;
	topW: number; // hoodie width at the shoulders
	hemW: number; // hoodie width at the hem
	legX: number;
	armLen: number;
	armW: number;
	hair: Hair | 'tuft';
	glasses: boolean;
	sitting: boolean;
	lines: boolean; // tired lines under the eyes
};

const BROWN: Hair = {fill: '#62402A', strand: '#1F1F24', lift: 0, scale: 1};
const BUILDS: Record<DrewAge, Build> = {
	0: {R: 52, headY: -116, headX: 0, shoulderY: -68, hemY: -20, topW: 60, hemW: 70, legX: 12, armLen: 36, armW: 12, hair: 'tuft', glasses: false, sitting: true, lines: false},
	7: {R: 40, headY: -186, headX: 0, shoulderY: -148, hemY: -86, topW: 52, hemW: 56, legX: 8, armLen: 58, armW: 11, hair: BROWN, glasses: false, sitting: false, lines: false},
	24: {R: 46, headY: -246, headX: 0, shoulderY: -200, hemY: -112, topW: 62, hemW: 66, legX: 11, armLen: 84, armW: 12, hair: BROWN, glasses: false, sitting: false, lines: false},
	45: {R: 46, headY: -246, headX: 0, shoulderY: -200, hemY: -112, topW: 66, hemW: 84, legX: 12, armLen: 84, armW: 12, hair: {...BROWN, temple: '#A8A29A'}, glasses: false, sitting: false, lines: true},
	65: {R: 45, headY: -238, headX: 6, shoulderY: -194, hemY: -110, topW: 64, hemW: 76, legX: 12, armLen: 82, armW: 12, hair: {fill: '#DAD5CC', strand: '#8F8981', lift: 0.12, scale: 0.92}, glasses: true, sitting: false, lines: true},
};

export const DREW_AGES: DrewAge[] = [0, 7, 24, 45, 65];

const ink = (w: number) => ({stroke: INK, strokeWidth: w, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const});

export const Drew: React.FC<{
	age: DrewAge;
	x: number;
	y: number;
	scale?: number;
	expression?: DrewExpression;
	pose?: DrewPose;
	blink?: boolean;
	ticks?: boolean; // the little stress marks next to his head
	flip?: boolean;
}> = ({age, x, y, scale = 1, expression = 'neutral', pose = 'down', blink = false, ticks = false, flip = false}) => {
	const b = BUILDS[age];
	const R = b.R;
	const hx = b.headX;
	const hy = b.headY;
	const k = 1.3; // overall size, so an adult is about as tall as the old "You"
	const clipId = `drew-face-${age}-${Math.round(x)}-${Math.round(y)}`;

	const shadow = <ellipse cx={0} cy={-1} rx={b.hemW * 0.75} ry={7} fill="rgba(70,55,40,0.16)" />;

	const legs = () => {
		if (b.sitting) {
			return (
				<g>
					<path d={`M ${-b.legX},${b.hemY - 4} L ${-b.legX - 22},${-8}`} fill="none" {...ink(5)} />
					<path d={`M ${b.legX},${b.hemY - 4} L ${b.legX + 22},${-8}`} fill="none" {...ink(5)} />
					<ellipse cx={-b.legX - 30} cy={-7} rx={13} ry={7} fill={SHOE} {...ink(3)} />
					<ellipse cx={b.legX + 30} cy={-7} rx={13} ry={7} fill={SHOE} {...ink(3)} />
				</g>
			);
		}
		return (
			<g>
				<path d={`M ${-b.legX},${b.hemY - 4} L ${-b.legX - 3},${-8}`} fill="none" {...ink(4.6)} />
				<path d={`M ${b.legX},${b.hemY - 4} L ${b.legX + 3},${-8}`} fill="none" {...ink(4.6)} />
				<ellipse cx={-b.legX - 12} cy={-6} rx={age === 7 ? 12 : 15} ry={6} fill={SHOE} {...ink(3)} />
				<ellipse cx={b.legX + 12} cy={-6} rx={age === 7 ? 12 : 15} ry={6} fill={SHOE} {...ink(3)} />
			</g>
		);
	};

	const tw = b.topW / 2;
	const bw = b.hemW / 2;
	const sy = b.shoulderY;
	const hem = b.hemY;
	const torsoPath = `M ${-tw + 8},${sy}
		Q ${-tw - 2},${sy + 4} ${-tw - 3},${sy + 22}
		L ${-bw},${hem - 6}
		Q ${-bw},${hem} ${-bw + 8},${hem}
		L ${bw - 8},${hem}
		Q ${bw},${hem} ${bw},${hem - 6}
		L ${tw + 3},${sy + 22}
		Q ${tw + 2},${sy + 4} ${tw - 8},${sy} Z`;

	const torso = () => {
		const h = hem - sy;
		const pTop = sy + h * 0.56;
		const pBot = hem - 9;
		const pw = Math.min(tw, bw) * 0.6;
		return (
			<g>
				<path d={torsoPath} fill="url(#drew-hatch)" {...ink(3.4)} />
				{/* shadow side */}
				<path d={`M ${tw - 6},${sy + 10} L ${bw - 4},${hem - 4} L ${bw - 22},${hem - 4} Z`} fill={INK} opacity={0.12} />
				{/* hem band */}
				<path d={`M ${-bw + 3},${hem - 11} Q 0,${hem - 9} ${bw - 3},${hem - 11}`} fill="none" {...ink(2.4)} />
				{/* front pocket */}
				<path
					d={`M ${-pw},${pTop} L ${pw},${pTop} Q ${pw + 8},${(pTop + pBot) / 2} ${pw + 10},${pBot} L ${-pw - 10},${pBot} Q ${-pw - 8},${(pTop + pBot) / 2} ${-pw},${pTop} Z`}
					fill="url(#drew-hatch-light)"
					{...ink(2.6)}
				/>
			</g>
		);
	};

	const hood = () => (
		<g>
			<path d={`M ${hx * 0.5 - tw * 0.92},${sy + 10} Q ${hx * 0.5 - tw * 0.95},${sy - 12} ${hx * 0.5},${sy - 12} Q ${hx * 0.5 + tw * 0.95},${sy - 12} ${hx * 0.5 + tw * 0.92},${sy + 10} Q ${hx * 0.5},${sy + 16} ${hx * 0.5 - tw * 0.92},${sy + 10} Z`} fill="url(#drew-hatch)" {...ink(3)} />
			{/* V opening with the light shirt inside */}
			<path d={`M ${hx * 0.5 - 13},${sy - 2} L ${hx * 0.5},${sy + 18} L ${hx * 0.5 + 13},${sy - 2} Z`} fill="#F7F3EA" {...ink(2.4)} />
			{/* drawstrings */}
			{[-1, 1].map((s) => (
				<g key={s}>
					<path d={`M ${s * 9},${sy + 4} L ${s * 11},${sy + 34}`} fill="none" stroke={INK} strokeWidth={5} strokeLinecap="round" />
					<path d={`M ${s * 9},${sy + 4} L ${s * 11},${sy + 34}`} fill="none" stroke={STRING} strokeWidth={2.4} strokeLinecap="round" />
				</g>
			))}
		</g>
	);

	const arm = (side: -1 | 1) => {
		const angle = pose === 'cheer' ? 155 : pose === 'hold' && side === 1 ? 72 : 11;
		const ax = side * (tw + 3);
		const ay = sy + 8;
		const len = b.armLen;
		const w = b.armW;
		return (
			<g transform={`rotate(${-side * angle} ${ax} ${ay})`}>
				<path
					d={`M ${ax - w / 2},${ay} L ${ax - w / 2 + 1},${ay + len - 6} Q ${ax},${ay + len + 2} ${ax + w / 2 - 1},${ay + len - 6} L ${ax + w / 2},${ay} Z`}
					fill="url(#drew-hatch)"
					{...ink(3.2)}
				/>
				<path d={`M ${ax - w / 2 + 1},${ay + len - 12} L ${ax + w / 2 - 1},${ay + len - 12}`} {...ink(2)} />
				<circle cx={ax} cy={ay + len + 3} r={w * 0.48} fill={FACE} {...ink(2.8)} />
				{pose === 'hold' && side === 1 ? (
					// the form, held up
					<g transform={`translate(${ax + 6},${ay + len + 14}) rotate(${72})`}>
						<rect x={-26} y={-6} width={50} height={64} rx={2} fill="#FBF7EE" {...ink(3)} />
						{[8, 18, 28, 38].map((ly) => (
							<line key={ly} x1={-17} y1={ly} x2={15} y2={ly} stroke="#8E877C" strokeWidth={2.2} strokeLinecap="round" />
						))}
						<path d={`M -17,50 q 6,-6 12,0 t 12,0`} fill="none" stroke="#D9534F" strokeWidth={2.4} strokeLinecap="round" />
					</g>
				) : null}
			</g>
		);
	};

	// Drew's hair, as on the channel: loose tapered brush strands, not a solid cap.
	// A few sweep right across the top, a few hang down the left side and flare
	// past the outline, a few stick up. Units of R around the head centre, y up is negative.
	// [rootX, rootY, ctrlX, ctrlY, tipX, tipY, width, kind] kind: 0 brown, 1 dark, 2 outer (gray at 45)
	const STRANDS: [number, number, number, number, number, number, number, 0 | 1 | 2][] = [
		// thin dark strands first: sweeping right, flaring left, sticking up
		[-0.1, -1.02, 0.45, -1.3, 1.1, -0.72, 0.09, 1],
		[0.15, -1.0, 0.65, -1.16, 0.98, -0.5, 0.08, 2],
		[-0.5, -0.96, -1.3, -0.95, -1.45, -0.25, 0.09, 2],
		[-0.6, -0.9, -1.25, -0.6, -1.25, 0.15, 0.08, 2],
		[-0.25, -1.04, -1.0, -1.35, -1.38, -0.7, 0.09, 1],
		[0.0, -1.02, 0.1, -1.34, 0.4, -1.36, 0.07, 1],
		[0.38, -0.98, 0.62, -1.22, 0.9, -1.12, 0.07, 1],
		// brown locks on top: one arching right, one hanging over the left of the face
		[-0.2, -0.98, 0.3, -1.08, 0.74, -0.8, 0.13, 0],
		[-0.45, -0.96, -1.0, -0.95, -1.12, -0.35, 0.13, 0],
		[-0.35, -1.0, 0.2, -1.42, 1.02, -0.9, 0.2, 0],
		[-0.15, -1.04, -0.7, -1.1, -0.86, -0.28, 0.24, 0],
	];

	// scale around the crown so a smaller head of hair still sits on top of the head;
	// lift raises the lower ends more than the roots (a receding hairline)
	const hairPt = (u: number, v: number, s: number, lift: number): [number, number] => {
		const raised = v - lift * Math.min(1, Math.max(0, (v + 1) / 0.5));
		return [hx + u * s * R, hy + (-1 + (raised + 1) * s) * R];
	};

	const strandPath = (st: (typeof STRANDS)[number], s: number, lift: number) => {
		const [x1, y1, cx, cy, x2, y2, w] = st;
		const [ax, ay] = hairPt(x1, y1, s, lift);
		const [qx, qy] = hairPt(cx, cy, s, lift);
		const [tx, ty] = hairPt(x2, y2, s, lift);
		const len = Math.hypot(tx - ax, ty - ay) || 1;
		const nx = (-(ty - ay) / len) * w * R * 0.5;
		const ny = ((tx - ax) / len) * w * R * 0.5;
		return {
			outline: `M ${ax + nx * 0.7},${ay + ny * 0.7} Q ${qx + nx * 1.4},${qy + ny * 1.4} ${tx},${ty} Q ${qx - nx * 1.4},${qy - ny * 1.4} ${ax - nx * 0.7},${ay - ny * 0.7} Q ${ax - (tx - ax) * 0.05},${ay - (ty - ay) * 0.05} ${ax + nx * 0.7},${ay + ny * 0.7} Z`,
			spine: `M ${ax},${ay} Q ${qx},${qy} ${tx},${ty}`,
		};
	};

	const head = () => {
		const eyeY = hy + R * 0.02;
		const eyeDx = R * 0.3;
		const smile = expression === 'smile';
		const mouthY = hy + R * 0.34;
		const browsUp = expression === 'worried' || expression === 'shocked';
		const brow = (s: -1 | 1) => {
			const inner = hx + s * R * 0.16;
			const outer = hx + s * R * 0.46;
			const by = eyeY - R * 0.24;
			const tilt = expression === 'angry' ? R * 0.1 : browsUp ? -R * 0.1 : 0;
			return <path d={`M ${inner},${by + tilt} Q ${(inner + outer) / 2},${by - R * 0.06} ${outer},${by - tilt * 0.3}`} fill="none" {...ink(3.2)} />;
		};
		const mouth = () => {
			if (smile) {
				return (
					<g>
						<path d={`M ${hx - R * 0.36},${mouthY - 2} Q ${hx},${mouthY + R * 0.62} ${hx + R * 0.36},${mouthY - 2} Z`} fill={MOUTH} {...ink(3)} />
						<ellipse cx={hx} cy={mouthY + R * 0.2} rx={R * 0.14} ry={R * 0.07} fill={TONGUE} />
					</g>
				);
			}
			if (expression === 'content') return <path d={`M ${hx - R * 0.24},${mouthY} Q ${hx},${mouthY + R * 0.2} ${hx + R * 0.24},${mouthY}`} fill="none" {...ink(3.2)} />;
			if (expression === 'shocked') return <ellipse cx={hx} cy={mouthY + R * 0.06} rx={R * 0.11} ry={R * 0.15} fill={MOUTH} {...ink(3)} />;
			if (expression === 'worried')
				return <path d={`M ${hx - R * 0.24},${mouthY + R * 0.1} Q ${hx - R * 0.08},${mouthY - R * 0.06} ${hx},${mouthY + R * 0.02} Q ${hx + R * 0.1},${mouthY - R * 0.08} ${hx + R * 0.24},${mouthY + R * 0.08}`} fill="none" {...ink(3.2)} />;
			if (expression === 'angry') return <path d={`M ${hx - R * 0.26},${mouthY + R * 0.1} Q ${hx},${mouthY - R * 0.12} ${hx + R * 0.26},${mouthY + R * 0.1}`} fill="none" {...ink(3.4)} />;
			return <path d={`M ${hx - R * 0.16},${mouthY + 2} Q ${hx},${mouthY + 5} ${hx + R * 0.16},${mouthY + 1}`} fill="none" {...ink(3)} />;
		};
		const eyes = () => {
			if (blink || expression === 'content') {
				return [-1, 1].map((s) => (
					<path key={s} d={`M ${hx + s * eyeDx - R * 0.1},${eyeY} Q ${hx + s * eyeDx},${eyeY + R * 0.1} ${hx + s * eyeDx + R * 0.1},${eyeY}`} fill="none" {...ink(3)} />
				));
			}
			const big = expression === 'shocked' ? 1.35 : 1;
			return [-1, 1].map((s) => <ellipse key={s} cx={hx + s * eyeDx} cy={eyeY} rx={R * 0.085 * big} ry={R * 0.12 * big} fill={INK} />);
		};
		const hair = b.hair;
		return (
			<g>
				<radialGradient id={`${clipId}-g`} cx="0.4" cy="0.38" r="0.68">
					<stop offset="0.55" stopColor={FACE} />
					<stop offset="1" stopColor={FACE_SHADE} />
				</radialGradient>
				<circle cx={hx} cy={hy} r={R} fill={`url(#${clipId}-g)`} />
				<clipPath id={clipId}>
					<circle cx={hx} cy={hy} r={R} />
				</clipPath>
				<g clipPath={`url(#${clipId})`}>
					<circle cx={hx - R * 0.25} cy={hy - R * 0.2} r={R * 1.12} fill="none" stroke="url(#drew-hatch-face)" strokeWidth={R * 0.3} opacity={0.35} />
				</g>
				<circle cx={hx} cy={hy} r={R} fill="none" {...ink(3.8)} />
				{hair === 'tuft' ? (
					<path
						d={`M ${hx - R * 0.2},${hy - R * 0.94} Q ${hx - R * 0.32},${hy - R * 1.3} ${hx - R * 0.06},${hy - R * 1.18} Q ${hx + R * 0.02},${hy - R * 1.42} ${hx + R * 0.16},${hy - R * 1.16} Q ${hx + R * 0.38},${hy - R * 1.3} ${hx + R * 0.26},${hy - R * 0.94} Z`}
						fill="#6B4528"
						{...ink(3)}
					/>
				) : (
					<g>
						{STRANDS.map((st, i) => {
							const {outline, spine} = strandPath(st, hair.scale, hair.lift);
							const kind = st[7];
							const fill = kind === 0 ? hair.fill : kind === 2 && hair.temple ? hair.temple : hair.strand;
							return (
								<g key={i}>
									<path d={outline} fill={fill} {...ink(fill === hair.fill ? 2.6 : 1.4)} />
									{fill === hair.fill ? <path d={spine} fill="none" stroke={hair.strand} strokeWidth={1.4} strokeLinecap="round" opacity={0.5} /> : null}
								</g>
							);
						})}
						{(() => {
							// a loose curl at the top left, open like a quick pen loop
							const [x1, y1] = hairPt(-0.34, -1.06, hair.scale, hair.lift);
							const [c1x, c1y] = hairPt(-0.5, -1.36, hair.scale, hair.lift);
							const [x2, y2] = hairPt(-0.86, -1.2, hair.scale, hair.lift);
							const [c2x, c2y] = hairPt(-1.0, -1.06, hair.scale, hair.lift);
							const [x3, y3] = hairPt(-0.84, -0.98, hair.scale, hair.lift);
							return <path d={`M ${x1},${y1} Q ${c1x},${c1y} ${x2},${y2} Q ${c2x},${c2y} ${x3},${y3}`} fill="none" stroke={hair.strand} strokeWidth={3} strokeLinecap="round" />;
						})()}
					</g>
				)}
				{eyes()}
				{expression !== 'neutral' && expression !== 'smile' && expression !== 'content' ? (
					<>
						{brow(-1)}
						{brow(1)}
					</>
				) : null}
				{b.lines
					? [-1, 1].map((s) => (
							<path key={s} d={`M ${hx + s * eyeDx - R * 0.08},${eyeY + R * 0.2} Q ${hx + s * eyeDx},${eyeY + R * 0.24} ${hx + s * eyeDx + R * 0.08},${eyeY + R * 0.2}`} fill="none" stroke={INK} strokeWidth={1.6} opacity={0.6} />
						))
					: null}
				{mouth()}
				{b.glasses ? (
					<g fill="none" {...ink(2.6)}>
						<circle cx={hx - eyeDx} cy={eyeY} r={R * 0.2} />
						<circle cx={hx + eyeDx} cy={eyeY} r={R * 0.2} />
						<path d={`M ${hx - eyeDx + R * 0.2},${eyeY - 1} Q ${hx},${eyeY - 5} ${hx + eyeDx - R * 0.2},${eyeY - 1}`} />
					</g>
				) : null}
				{ticks
					? [-66, -46, -20, -125, -148, -170].map((a) => {
							const rad = (a * Math.PI) / 180;
							// outside the hair, as on the channel: further out on the left, where the strands flare
							const left = a < -90;
							const r1 = R * (left ? 1.58 : 1.52);
							const r2 = R * (left ? 1.82 : 1.76);
							return (
								<line key={a} x1={hx + Math.cos(rad) * r1} y1={hy + Math.sin(rad) * r1} x2={hx + Math.cos(rad) * r2} y2={hy + Math.sin(rad) * r2} {...ink(3)} />
							);
						})
					: null}
			</g>
		);
	};

	return (
		<g transform={`translate(${x},${y}) scale(${(flip ? -1 : 1) * scale * k},${scale * k})`}>
			<defs>
				<pattern id="drew-hatch" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(-30)">
					<rect width="5" height="5" fill={NAVY} />
					<line x1="0" y1="2.5" x2="5" y2="2.5" stroke="#243A63" strokeWidth="1.2" opacity="0.6" />
				</pattern>
				<pattern id="drew-hatch-light" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(-30)">
					<rect width="5" height="5" fill="#4B68A0" />
					<line x1="0" y1="2.5" x2="5" y2="2.5" stroke="#2C4470" strokeWidth="1.2" opacity="0.55" />
				</pattern>
				<pattern id="drew-hatch-face" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(-35)">
					<line x1="0" y1="3.5" x2="7" y2="3.5" stroke="#C9A27C" strokeWidth="1.1" />
				</pattern>
			</defs>
			<g filter="url(#ink-rough)">
				{shadow}
				{legs()}
				{torso()}
				{arm(-1)}
				{arm(1)}
				{hood()}
				{head()}
			</g>
		</g>
	);
};
