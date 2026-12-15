export interface SidePanelBodyProps {
  id: string;
  onClose: () => void;
}

export type TaskPanelProps = SidePanelBodyProps;
export type StoryPanelProps = SidePanelBodyProps;
export type EpicPanelProps = SidePanelBodyProps;
