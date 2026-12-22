// Accept/Decline or Join strip shown inside the open conversation.
export default function CallBanner({ calls, conversationId }) {
  if (calls.call) return null;
  const incoming = calls.incomingCalls[conversationId];
  const active = calls.activeCalls[conversationId];

  if (incoming) {
    return (
      <div className="call-banner">
        <span>Incoming {incoming.callType} call...</span>
        <div className="call-banner-actions">
          <button type="button" className="call-button accept" onClick={() => calls.joinCall(incoming)}>
            Accept
          </button>
          <button type="button" className="call-button end" onClick={() => calls.declineCall(incoming)}>
            Decline
          </button>
        </div>
      </div>
    );
  }
  if (!active) return null;
  return (
    <div className="call-banner">
      <span>{active.media === "video" ? "Video" : "Voice"} call in progress</span>
      <button type="button" className="call-button accept" onClick={() => calls.joinCall(active)}>
        Join
      </button>
    </div>
  );
}
