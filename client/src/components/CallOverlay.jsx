import { useEffect, useRef } from "react";
import { Mic, MicOff, PhoneOff, Video, VideoOff, X } from "lucide-react";

function Tile({ label, stream, self = false, showVideo }) {
  const ref = useRef(null);
  useEffect(() => {
    if (ref.current && ref.current.srcObject !== stream) ref.current.srcObject = stream ?? null;
  }, [stream]);

  return (
    <div className="call-tile">
      {/* The element stays mounted even without video, because it also plays the audio. */}
      <video ref={ref} autoPlay playsInline muted={self} className={showVideo ? (self ? "mirrored" : "") : "audio-only"} />
      {!showVideo && <div className="call-avatar">{label.charAt(0).toUpperCase()}</div>}
      <span>{label}</span>
    </div>
  );
}

function CallOverlay({ calls, conversations }) {
  const { call, peers, localStream, muted, cameraOff, callError } = calls;
  const nameOf = (id) => conversations.find((item) => item.id === id)?.name || "Conversation";
  const participants = (id) => conversations.find((item) => item.id === id)?.participants || [];
  const displayName = (userId, fallback) =>
    participants(call.conversationId).find((item) => item.userId === userId)?.displayName || fallback || "Participant";

  return (
    <>
      {callError && (
        <div className="call-toast" role="alert">
          {callError}
          <button type="button" onClick={calls.clearCallError} aria-label="Dismiss"><X size={16} /></button>
        </div>
      )}

      {call && (
        <section className="call-screen" role="dialog" aria-label="Call">
          <header>
            <strong>{nameOf(call.conversationId)}</strong>
            <span>{Object.keys(peers).length === 0 ? "Calling..." : `${Object.keys(peers).length + 1} in call`}</span>
          </header>
          <div className="call-grid">
            {Object.entries(peers).map(([userId, peer]) => (
              <Tile
                key={userId}
                label={displayName(userId, peer.username)}
                stream={peer.stream}
                showVideo={call.media === "video" && Boolean(peer.stream?.getVideoTracks().length)}
              />
            ))}
            <Tile
              label="You"
              self
              stream={localStream}
              showVideo={call.media === "video" && !cameraOff && Boolean(localStream?.getVideoTracks().length)}
            />
          </div>
          <footer>
            <button type="button" className="call-control" onClick={calls.toggleMute} aria-label={muted ? "Unmute" : "Mute"} title={muted ? "Unmute" : "Mute"}>
              {muted ? <MicOff size={22} /> : <Mic size={22} />}
            </button>
            {call.media === "video" && (
              <button type="button" className="call-control" onClick={calls.toggleCamera} aria-label={cameraOff ? "Turn camera on" : "Turn camera off"} title={cameraOff ? "Turn camera on" : "Turn camera off"}>
                {cameraOff ? <VideoOff size={22} /> : <Video size={22} />}
              </button>
            )}
            <button type="button" className="call-control end" onClick={calls.leaveCall} aria-label="Hang up" title="Hang up">
              <PhoneOff size={22} />
            </button>
          </footer>
        </section>
      )}
    </>
  );
}

export default CallOverlay;
