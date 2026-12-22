import { useState } from "react";
import { Search } from "lucide-react";
import { useUserSearch } from "../hooks/useUserSearch.js";
import {
  addGroupMember,
  deleteGroup,
  leaveGroup,
  removeGroupMember,
  renameGroupConversation,
  setGroupMemberRole,
  transferGroupOwnership,
} from "../services/messaging.service.js";

export default function GroupPanel({ conversation, user, csrfToken, onChanged, onClosed }) {
  const [renameValue, setRenameValue] = useState(conversation.name);
  const [error, setError] = useState("");
  const search = useUserSearch();

  async function runGroupAction(work) {
    setError("");
    try {
      await work();
      await onChanged();
    } catch (failure) {
      setError(failure.message || "The group action failed.");
    }
  }

  return (
    <section className="group-panel">
      <h3>Group settings</h3>
      {(conversation.myRole === "owner" || conversation.myRole === "admin") && (
        <form
          className="group-rename"
          onSubmit={(event) => {
            event.preventDefault();
            runGroupAction(() => renameGroupConversation(
              conversation.id,
              renameValue.trim(),
              csrfToken,
            ));
          }}
        >
          <input
            value={renameValue}
            onChange={(event) => setRenameValue(event.target.value)}
            maxLength={100}
            aria-label="Group name"
          />
          <button type="submit">Rename</button>
        </form>
      )}
      <div className="group-members">
        {conversation.participants.map((participant) => (
          <div className="group-member" key={participant.userId}>
            <div>
              <strong>{participant.displayName}</strong>
              <p>@{participant.username} · {participant.role}</p>
            </div>
            {participant.userId !== user.id && conversation.myRole === "owner" && (
              <div className="group-member-actions">
                {participant.role === "member" && (
                  <button
                    type="button"
                    onClick={() => runGroupAction(() => setGroupMemberRole(
                      conversation.id,
                      participant.userId,
                      "admin",
                      csrfToken,
                    ))}
                  >
                    Make admin
                  </button>
                )}
                {participant.role === "admin" && (
                  <button
                    type="button"
                    onClick={() => runGroupAction(() => setGroupMemberRole(
                      conversation.id,
                      participant.userId,
                      "member",
                      csrfToken,
                    ))}
                  >
                    Remove admin
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => runGroupAction(() => transferGroupOwnership(
                    conversation.id,
                    participant.userId,
                    csrfToken,
                  ))}
                >
                  Transfer ownership
                </button>
              </div>
            )}
            {participant.userId !== user.id
              && (conversation.myRole === "owner"
                || (conversation.myRole === "admin" && participant.role === "member")) && (
                <button
                  type="button"
                  onClick={() => runGroupAction(() => removeGroupMember(
                    conversation.id,
                    participant.userId,
                    csrfToken,
                  ))}
                >
                  Remove
                </button>
              )}
          </div>
        ))}
      </div>
      {(conversation.myRole === "owner" || conversation.myRole === "admin") && (
        <div className="group-add">
          <p>Search to add a member, then tap a result.</p>
          <div className="new-chat-search">
            <Search size={16} />
            <input
              value={search.query}
              onChange={(event) => search.setQuery(event.target.value)}
              placeholder="Search accounts to add"
            />
          </div>
          {search.results.map((result) => (
            <button
              key={result.id}
              type="button"
              className="user-result"
              onClick={() => runGroupAction(() => addGroupMember(
                conversation.id,
                result.id,
                csrfToken,
              ))}
            >
              <strong>{result.displayName}</strong>
              <span>@{result.username}</span>
            </button>
          ))}
        </div>
      )}
      {error && <p className="page-error">{error}</p>}
      <div className="group-footer-actions">
        {conversation.myRole !== "owner" && (
          <button
            type="button"
            onClick={() => runGroupAction(async () => {
              await leaveGroup(conversation.id, csrfToken);
              onClosed();
            })}
          >
            Leave group
          </button>
        )}
        {conversation.myRole === "owner" && (
          <button
            type="button"
            className="danger"
            onClick={() => runGroupAction(async () => {
              await deleteGroup(conversation.id, csrfToken);
              onClosed();
            })}
          >
            Delete group
          </button>
        )}
      </div>
    </section>
  );
}
