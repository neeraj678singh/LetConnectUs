import { useState } from "react";
import { Phone, PhoneOff, Video, X } from "lucide-react";

// One row per ringing call, pinned to the top of the app whatever is open.
function IncomingCallBanner({ calls, conversations, onOpen }) {
  const [dismissed, setDismissed] = useState([]);
  const ringing = calls.call
    ? []
    : Object.values(calls.incomingCalls).filter((item) => !dismissed.includes(item.callId));
  if (ringing.length === 0) return null;

  return (
    <div className="incoming-banners">
      {ringing.map((item) => {
        const conversation = conversations.find((entry) => entry.id === item.conversationId);
        const caller = conversation?.participants.find((person) => person.userId === item.callerId);
        const callerName = caller?.displayName || `@${item.startedBy.username}`;
        const Icon = item.callType === "video" ? Video : Phone;
        return (
          <div className="incoming-banner" role="alert" key={item.callId}>
            <button type="button" className="incoming-banner-open" onClick={() => onOpen(item.conversationId)}>
              <span className="ringing-icon"><Icon size={18} /></span>
              <span>
                <strong>{callerName}</strong>
                <small>
                  Incoming {item.callType} call
                  {conversation?.type === "group" ? ` in ${conversation.name}` : ""}
                </small>
              </span>
            </button>
            <button type="button" className="call-button accept" onClick={() => { onOpen(item.conversationId); calls.joinCall(item); }} aria-label="Accept" title="Accept">
              <Phone size={16} />
            </button>
            <button type="button" className="call-button end" onClick={() => calls.declineCall(item)} aria-label="Decline" title="Decline">
              <PhoneOff size={16} />
            </button>
            <button type="button" className="incoming-banner-dismiss" onClick={() => setDismissed((ids) => [...ids, item.callId])} aria-label="Hide notification" title="Hide (the call keeps ringing)">
              <X size={16} />
            </button>
          </div>
        );
      })}
    </div>
  );
}

export default IncomingCallBanner;
