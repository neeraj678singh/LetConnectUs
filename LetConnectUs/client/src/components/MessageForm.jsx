import { useRef } from "react";
import { Paperclip, Send } from "lucide-react";

export default function MessageForm({ text, setText, onSend, onFile, sending, socketConnected }) {
  const fileInputRef = useRef(null);

  function handleSubmit(event) {
    event.preventDefault();
    onSend();
  }

  function handlePick(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    onFile(file);
  }

  return (
    <form className="message-form" onSubmit={handleSubmit}>
      <input
        ref={fileInputRef}
        type="file"
        hidden
        onChange={handlePick}
        accept="image/jpeg,image/png,image/gif,image/webp,video/mp4,video/webm,video/quicktime,audio/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.odt,.ods,.odp,.rtf,.txt,.csv,.zip"
      />
      <button
        type="button"
        className="icon-button"
        aria-label="Attach file"
        title="Attach a file (or drag and drop)"
        disabled={sending || !socketConnected}
        onClick={() => fileInputRef.current?.click()}
      >
        <Paperclip size={19} />
      </button>
      <input
        value={text}
        onChange={(event) => setText(event.target.value)}
        placeholder="Type your message..."
        maxLength={10000}
        aria-label="Message"
      />
      <button
        type="submit"
        className="send-button"
        disabled={!text.trim() || sending || !socketConnected}
        aria-label="Send message"
        title="Send message"
      >
        <Send size={19} />
      </button>
    </form>
  );
}
