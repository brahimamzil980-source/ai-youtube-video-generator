import React from 'react';
import {Composition, Still} from 'remotion';
import {Sheet, TestClip} from './Scenes';
import {StyleId} from './styles';

const IDS: StyleId[] = ['paper', 'chalk', 'riso', 'ink'];

export const Root: React.FC = () => (
	<>
		{IDS.map((id) => (
			<React.Fragment key={id}>
				<Still id={`Sheet-${id}`} component={Sheet} defaultProps={{style: id}} width={1920} height={1080} />
				<Composition id={`Test-${id}`} component={TestClip} defaultProps={{style: id}} durationInFrames={240} fps={30} width={1920} height={1080} />
			</React.Fragment>
		))}
	</>
);
