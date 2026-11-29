"use client";

import { useChat } from "@ai-sdk/react";
import { getToolName, isToolUIPart, lastAssistantMessageIsCompleteWithApprovalResponses } from "ai";
import { useState } from "react";

export default function Chat() {
  const [input, setInput] = useState("");
  const { messages, sendMessage, addToolApprovalResponse, status } = useChat({
    // After the user approves or denies, send the answer back so the server runs (or skips) the tool.
    sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithApprovalResponses,
  });

  return (
    <main style={{ maxWidth: 720, margin: "0 auto", padding: 16, fontFamily: "system-ui, sans-serif" }}>
      <h1>NodeRings agent</h1>
      {messages.map((m) => (
        <div key={m.id} style={{ margin: "12px 0" }}>
          <strong>{m.role === "user" ? "You" : "Agent"}</strong>
          {m.parts.map((part, i) => {
            const key = `${m.id}-${i}`;
            if (part.type === "text") return <p key={key}>{part.text}</p>;
            if (!isToolUIPart(part)) return null;
            const name = getToolName(part);
            switch (part.state) {
              case "approval-requested":
                return (
                  <div key={key} style={{ border: "1px solid #d97706", borderRadius: 8, padding: 8 }}>
                    <p>
                      Approve <code>{name}</code>? {part.approval.requestReason}
                    </p>
                    <pre style={{ whiteSpace: "pre-wrap" }}>{JSON.stringify(part.input, null, 2)}</pre>
                    <button type="button" onClick={() => addToolApprovalResponse({ id: part.approval.id, approved: true })}>
                      Approve
                    </button>{" "}
                    <button type="button" onClick={() => addToolApprovalResponse({ id: part.approval.id, approved: false })}>
                      Deny
                    </button>
                  </div>
                );
              case "output-available":
                return (
                  <details key={key}>
                    <summary>
                      <code>{name}</code> result
                    </summary>
                    <pre style={{ whiteSpace: "pre-wrap" }}>{JSON.stringify(part.output, null, 2)}</pre>
                  </details>
                );
              case "output-denied":
                return (
                  <p key={key}>
                    <code>{name}</code> was denied.
                  </p>
                );
              case "output-error":
                return (
                  <p key={key}>
                    <code>{name}</code> failed: {part.errorText}
                  </p>
                );
              default:
                return (
                  <p key={key}>
                    <code>{name}</code>…
                  </p>
                );
            }
          })}
        </div>
      ))}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!input.trim()) return;
          sendMessage({ text: input });
          setInput("");
        }}
      >
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Which of my servers are stopped?"
          disabled={status !== "ready"}
          style={{ width: "100%", padding: 8 }}
        />
      </form>
    </main>
  );
}
