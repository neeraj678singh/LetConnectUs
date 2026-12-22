import { useCallback, useEffect, useRef, useState } from "react";
import { emitWithAck, socket } from "../socket.js";

function toIncoming(info) {
  return {
    ...info, // callId, conversationId, media, startedBy: used to join
    callerId: info.startedBy.userId,
    callType: info.media === "video" ? "video" : "voice",
    status: "ringing",
  };
}

// One RTCPeerConnection per other participant (mesh). The person joining sends
// the offers, so two sides never offer at once.
export function useCall(enabled) {
  const [call, setCall] = useState(null); // { callId, conversationId, media }
  const [incomingCalls, setIncomingCalls] = useState({}); // ringing, by conversationId
  const [activeCalls, setActiveCalls] = useState({}); // by conversationId
  const [peers, setPeers] = useState({}); // userId -> { username, stream, state }
  const [localStream, setLocalStream] = useState(null);
  const [muted, setMuted] = useState(false);
  const [cameraOff, setCameraOff] = useState(false);
  const [callError, setCallError] = useState("");

  const callRef = useRef(null);
  const streamRef = useRef(null);
  const connections = useRef(new Map());
  const iceServers = useRef([]);
  const busy = useRef(false);
  const earlySignals = useRef([]);
  const endedCalls = useRef(new Set()); // events about these calls can arrive late: ignore them

  const stopRinging = useCallback((callId) => {
    setIncomingCalls((previous) => Object.fromEntries(
      Object.entries(previous).filter(([, item]) => item.callId !== callId),
    ));
  }, []);

  const updatePeer = useCallback((userId, patch) => {
    setPeers((previous) => ({ ...previous, [userId]: { ...previous[userId], ...patch } }));
  }, []);

  const dropPeer = useCallback((userId) => {
    connections.current.get(userId)?.pc.close();
    connections.current.delete(userId);
    setPeers((previous) => {
      const next = { ...previous };
      delete next[userId];
      return next;
    });
  }, []);

  const cleanup = useCallback(() => {
    for (const { pc } of connections.current.values()) pc.close();
    connections.current.clear();
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    callRef.current = null;
    earlySignals.current = [];
    setLocalStream(null);
    setPeers({});
    setCall(null);
    setMuted(false);
    setCameraOff(false);
  }, []);

  const sendSignal = useCallback((toUserId, payload) => {
    if (!callRef.current) return;
    emitWithAck("call:signal", { callId: callRef.current.callId, toUserId, ...payload });
  }, []);

  const getConnection = useCallback((userId) => {
    const existing = connections.current.get(userId);
    if (existing) return existing;

    const pc = new RTCPeerConnection({ iceServers: iceServers.current });
    const entry = { pc, candidates: [] };
    connections.current.set(userId, entry);
    const local = streamRef.current;
    local.getTracks().forEach((track) => pc.addTrack(track, local));

    const remote = new MediaStream();
    pc.ontrack = (event) => {
      remote.addTrack(event.track);
      updatePeer(userId, { stream: new MediaStream(remote.getTracks()) });
    };
    pc.onicecandidate = (event) => {
      if (event.candidate) sendSignal(userId, { candidate: event.candidate.toJSON() });
    };
    pc.onconnectionstatechange = () => updatePeer(userId, { state: pc.connectionState });
    return entry;
  }, [sendSignal, updatePeer]);

  const handleSignal = useCallback(async ({ fromUserId, description, candidate }) => {
    const entry = getConnection(fromUserId);
    const { pc } = entry;
    try {
      if (description) {
        await pc.setRemoteDescription(description);
        for (const queued of entry.candidates.splice(0)) await pc.addIceCandidate(queued);
        if (description.type === "offer") {
          await pc.setLocalDescription(await pc.createAnswer());
          sendSignal(fromUserId, { description: pc.localDescription.toJSON() });
        }
      } else if (candidate) {
        // Candidates can overtake the description; hold them until it arrives.
        if (pc.remoteDescription) await pc.addIceCandidate(candidate);
        else entry.candidates.push(candidate);
      }
    } catch (error) {
      console.error("Call signalling failed:", error);
    }
  }, [getConnection, sendSignal]);

  const enterCall = useCallback(async (media, eventName, payload) => {
    if (busy.current || callRef.current) return;
    busy.current = true;
    setCallError("");
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("Calls need HTTPS (or localhost) to use the microphone and camera.");
      }
      let stream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: media === "video" });
      } catch (error) {
        if (media !== "video") throw error;
        stream = await navigator.mediaDevices.getUserMedia({ audio: true }); // no usable camera
      }
      streamRef.current = stream;

      const result = await emitWithAck(eventName, payload);
      if (!result?.ok) throw new Error(result?.error || "Could not join the call.");

      iceServers.current = result.iceServers;
      callRef.current = { callId: result.callId, conversationId: result.conversationId, media: result.media };
      setCall(callRef.current);
      setLocalStream(stream);
      stopRinging(result.callId);

      for (const peer of result.peers) {
        updatePeer(peer.userId, { username: peer.username, state: "connecting" });
        const { pc } = getConnection(peer.userId);
        if (result.media === "video" && stream.getVideoTracks().length === 0) {
          pc.addTransceiver("video", { direction: "recvonly" });
        }
        await pc.setLocalDescription(await pc.createOffer());
        sendSignal(peer.userId, { description: pc.localDescription.toJSON() });
      }
      for (const early of earlySignals.current.splice(0)) await handleSignal(early);
    } catch (error) {
      cleanup();
      setCallError(error.name === "NotAllowedError"
        ? "Allow microphone and camera access to make calls."
        : error.message || "Could not start the call.");
    } finally {
      busy.current = false;
    }
  }, [cleanup, getConnection, handleSignal, sendSignal, stopRinging, updatePeer]);

  const startCall = useCallback(
    (conversationId, media) => enterCall(media, "call:start", { conversationId, media }),
    [enterCall],
  );

  const joinCall = useCallback(
    (target) => enterCall(target.media, "call:join", { callId: target.callId }),
    [enterCall],
  );

  const leaveCall = useCallback(() => {
    if (callRef.current) socket.emit("call:leave", { callId: callRef.current.callId });
    cleanup();
  }, [cleanup]);

  const declineCall = useCallback((target) => {
    socket.emit("call:decline", { callId: target.callId });
    stopRinging(target.callId);
  }, [stopRinging]);

  const toggleTrack = useCallback((kind, setOff) => {
    setOff((off) => {
      streamRef.current?.getTracks()
        .filter((track) => track.kind === kind)
        .forEach((track) => { track.enabled = off; });
      return !off;
    });
  }, []);

  useEffect(() => {
    if (!enabled) return undefined;

    const remember = (info) => {
      if (endedCalls.current.has(info.callId)) return;
      setActiveCalls((previous) => ({ ...previous, [info.conversationId]: info }));
    };

    async function onConnect() {
      const result = await emitWithAck("call:sync", {});
      if (result?.ok) {
        const live = result.calls.filter((item) => !endedCalls.current.has(item.callId));
        setActiveCalls(Object.fromEntries(live.map((item) => [item.conversationId, item])));
        setIncomingCalls(Object.fromEntries(
          live.filter((item) => item.ringing).map((item) => [item.conversationId, toIncoming(item)]),
        ));
      }
    }
    function onDisconnect() {
      cleanup();
      setIncomingCalls({});
      setActiveCalls({});
    }
    function onIncoming(info) {
      if (endedCalls.current.has(info.callId)) return;
      remember(info);
      if (!callRef.current) {
        setIncomingCalls((previous) => ({ ...previous, [info.conversationId]: toIncoming(info) }));
      }
    }
    function onEnded({ callId, conversationId, reason }) {
      endedCalls.current.add(callId);
      setActiveCalls((previous) => {
        if (previous[conversationId]?.callId !== callId) return previous;
        const next = { ...previous };
        delete next[conversationId];
        return next;
      });
      stopRinging(callId);
      if (callRef.current?.callId === callId) {
        cleanup();
        if (reason === "declined") setCallError("The call was declined.");
        if (reason === "no_answer") setCallError("No answer.");
      }
    }
    function onPeerJoined({ callId, peer }) {
      if (callRef.current?.callId === callId) updatePeer(peer.userId, { username: peer.username });
    }
    function onPeerLeft({ callId, userId }) {
      if (callRef.current?.callId === callId) dropPeer(userId);
    }
    function onSignal(data) {
      if (callRef.current?.callId === data.callId) handleSignal(data);
      else if (busy.current) earlySignals.current.push(data);
    }
    function onAnsweredElsewhere({ callId }) {
      stopRinging(callId);
    }

    const handlers = {
      connect: onConnect,
      disconnect: onDisconnect,
      "call:incoming": onIncoming,
      "call:state": remember,
      "call:ended": onEnded,
      "call:peer_joined": onPeerJoined,
      "call:peer_left": onPeerLeft,
      "call:signal": onSignal,
      "call:answered_elsewhere": onAnsweredElsewhere,
    };
    for (const [event, handler] of Object.entries(handlers)) socket.on(event, handler);

    return () => {
      for (const [event, handler] of Object.entries(handlers)) socket.off(event, handler);
      cleanup();
      setIncomingCalls({});
      setActiveCalls({});
    };
  }, [enabled, cleanup, dropPeer, handleSignal, stopRinging, updatePeer]);

  return {
    call, incomingCalls, activeCalls, peers, localStream, muted, cameraOff, callError,
    startCall, joinCall, leaveCall, declineCall,
    toggleMute: () => toggleTrack("audio", setMuted),
    toggleCamera: () => toggleTrack("video", setCameraOff),
    clearCallError: () => setCallError(""),
  };
}
