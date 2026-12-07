import React from 'react';
import LegacyAssessmentScreen from './LegacyAssessmentScreen';

/**
 * @param {{
 *   participant: import('../types/assessment').CollectionParticipant,
 *   samplingIntervalMs: number,
 *   initialSection?: 'home' | 'history',
 *   historyOrigin?: 'home' | 'execution',
 *   onExit: () => void,
 *   onOpenPostural?: () => void,
 *   onViewPosturalDetails?: (collection: object) => void,
 *   onCollectionsChanged?: (count: number, collections?: object[]) => void,
 *   onParticipantUpdated?: (previousKey: string, participant: object) => void
 * }} props
 */
export default function TestExecutionScreen(props) {
  return <LegacyAssessmentScreen {...props} />;
}
