import {
  ChatLayout,
  ChatMessage,
  ChatMessageBubble,
  ChatMessageList,
  ChatMessageMetadata,
} from "@astryxdesign/core/Chat";
import type { ReactNode } from "react";

export const WorkbenchDialogueMessage = ({
  sender,
  children,
  timestamp,
  name,
}: Readonly<{
  sender: "assistant" | "user";
  children: ReactNode;
  timestamp: string;
  name?: string;
}>) => (
  <ChatMessage sender={sender}>
    <ChatMessageBubble
      name={name}
      metadata={<ChatMessageMetadata timestamp={timestamp} />}
      className={sender === "user" ? "order-workbench-dialogue-reply" : undefined}
    >
      {children}
    </ChatMessageBubble>
  </ChatMessage>
);

export const WorkbenchDialogueMessages = ({ children }: Readonly<{ children: ReactNode }>) => (
  <ChatMessageList density="compact" gap={2} align="top">
    {children}
  </ChatMessageList>
);

export const WorkbenchDialogue = ({
  transcript,
  activity,
  relatedMaterial,
  composer,
  state,
}: Readonly<{
  transcript: ReactNode;
  activity?: ReactNode;
  relatedMaterial?: ReactNode;
  composer?: ReactNode;
  state?: ReactNode;
}>) => {
  const className =
    activity === undefined
      ? "order-workbench-dialogue"
      : "order-workbench-dialogue order-workbench-dialogue-has-activity";

  return (
    <section className={className}>
      <div className="order-workbench-dialogue-conversation">
        {/* ChatLayout owns the transcript scrollport and bottom-lock follow.
            With no external scrollRef its dock stays in flow: the footer below
            is a measured row after the scrollport, never an absolute overlay. */}
        <ChatLayout
          className="order-workbench-dialogue-chat"
          data-testid="workbench-dialogue-transcript"
          density="compact"
          composer={
            composer === undefined && state === undefined ? null : (
              <footer className="order-workbench-dialogue-footer" data-testid="workbench-dialogue-footer">
                {state === undefined ? null : <div className="order-workbench-dialogue-state">{state}</div>}
                {composer}
              </footer>
            )
          }
          scrollButton={null}
          emptyState={null}
        >
          {transcript}
        </ChatLayout>
      </div>
      {activity === undefined ? null : (
        <aside className="order-workbench-dialogue-activity" aria-label="Agent activity">
          {activity}
          {relatedMaterial === undefined ? null : (
            <section className="order-workbench-dialogue-related" aria-label="Related material">
              <h3>Related material</h3>
              {relatedMaterial}
            </section>
          )}
        </aside>
      )}
    </section>
  );
};
