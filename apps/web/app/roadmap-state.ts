export type RoadmapState = {
  view: 'list' | 'graph';
  filter: 'all' | 'main' | 'extra';
};
export type RoadmapAction =
  | { type: 'view'; value: RoadmapState['view'] }
  | { type: 'filter'; value: RoadmapState['filter'] };
export const initialRoadmapState: RoadmapState = {
  view: 'list',
  filter: 'all',
};
export function roadmapReducer(
  state: RoadmapState,
  action: RoadmapAction,
): RoadmapState {
  return action.type === 'view'
    ? { ...state, view: action.value }
    : { ...state, filter: action.value };
}
