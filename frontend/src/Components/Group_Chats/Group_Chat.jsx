import React, { useEffect, useState, useRef, useCallback } from "react";
import axios from "axios";
import Group_Header from "./Group_Header";

function GroupChatWindow({ conversationId }) {
  const [messages, setMessages] = useState([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [typingUsers, setTypingUsers] = useState([]);
  const [onlineUsers, setOnlineUsers] = useState([]);
  const [currentUser, setCurrentUser] = useState(null);
  const [page, setPage] = useState(1);

  const socketRef = useRef(null);
  const messagesEndRef = useRef(null);
  const typingTimeoutRef = useRef(null);

  // ---------- Cookie ----------
  const getCookie = (name) =>
    document.cookie
      .split("; ")
      .find((row) => row.startsWith(name + "="))
      ?.split("=")[1];

  const token = getCookie("token");

  // ---------- Reset on group change ----------
  useEffect(() => {
    setMessages([]);
    setPage(1);
    setHasMore(true);
    setTypingUsers([]);
    setOnlineUsers([]);
  }, [conversationId]);

  // ---------- Current user ----------
  const fetchCurrentUser = useCallback(async () => {
    try {
      const res = await axios.get(
        "http://localhost:8000/api/profile/me/",
        { headers: { Authorization: `Bearer ${token}` } }
      );
      setCurrentUser(res.data);
    } catch (err) {
      console.error(err);
    }
  }, [token]);

  // ---------- Fetch history ----------
  const fetchOlderMessages = async () => {
    if (!hasMore || loadingHistory) return;

    setLoadingHistory(true);

    try {
      const res = await axios.get(
        `http://localhost:8000/api/groups/${conversationId}/messages/?page=${page}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );

      const newMessages = res.data.results;

      if (!res.data.next) setHasMore(false);

      setMessages((prev) => {
        const combined = [...newMessages, ...prev];
        const unique = Array.from(
          new Map(combined.map((m) => [m.id, m])).values()
        );
        unique.sort(
          (a, b) => new Date(a.timestamp) - new Date(b.timestamp)
        );
        return unique;
      });

      setPage((p) => p + 1);
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingHistory(false);
    }
  };

  // ---------- Send ----------
  const sendMessage = useCallback((msg) => {
    if (!socketRef.current || socketRef.current.readyState !== 1) return;
    socketRef.current.send(
      JSON.stringify({ type: "new_message", message: msg.trim() })
    );
  }, []);

  const sendTyping = useCallback((typing) => {
    if (!socketRef.current || socketRef.current.readyState !== 1) return;
    socketRef.current.send(
      JSON.stringify({ type: typing ? "typing_start" : "typing_stop" })
    );
  }, []);

  // ---------- WebSocket ----------
  useEffect(() => {
    if (!currentUser?.id || !token) return;

    if (socketRef.current) socketRef.current.close();

    const ws = new WebSocket(
      `ws://localhost:8000/ws/chat/group/${conversationId}/?token=${token}`
    );

    socketRef.current = ws;

    ws.onmessage = (event) => {
      const data = JSON.parse(event.data);

      switch (data.type) {
        case "chat_message":
          const msg = {
            id: data.id,
            sender_id: data.sender_id,
            sender_name: data.sender_name,
            text: data.message,
            timestamp: data.timestamp,
            is_read: data.is_read ?? false,
          };

          setMessages((prev) =>
            prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]
          );
          break;

        case "typing_event":
          if (data.user_id === currentUser.id) break;

          setTypingUsers((prev) =>
            data.status === "start"
              ? prev.includes(data.user_name)
                ? prev
                : [...prev, data.user_name]
              : prev.filter((n) => n !== data.user_name)
          );
          break;

        case "user_status":
          setOnlineUsers((prev) =>
            data.status === "online"
              ? prev.includes(data.user_id)
                ? prev
                : [...prev, data.user_id]
              : prev.filter((id) => id !== data.user_id)
          );
          break;

        default:
          break;
      }
    };

    return () => ws.close();
  }, [conversationId, currentUser?.id, token]);

  useEffect(() => {
    fetchCurrentUser();
  }, [fetchCurrentUser]);

  useEffect(() => {
    if (conversationId) fetchOlderMessages();
  }, [conversationId]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  // ================= UI =================

  return (
    <div
      style={{
        height: "600px",
        display: "flex",
        flexDirection: "column",
        border: "1px solid #ccc",
        borderRadius: "10px",
        overflow: "hidden",
        background: "#ece5dd",
      }}
    >
      {/* Header */}
      <div style={{ background: "#fff", borderBottom: "1px solid #ddd" }}>
        <Group_Header conversation_id={conversationId} />
      </div>

      {/* Messages area */}
      <div
        style={{
          flex: 1,
          overflowY: "auto",
          padding: "15px",
        }}
        onScroll={(e) => {
          if (e.target.scrollTop < 50) fetchOlderMessages();
        }}
      >
        {loadingHistory && <div>Loading...</div>}

        {messages.map((msg) => {
          const isMine = msg.sender_id === currentUser?.id;

          return (
            <div
              key={msg.id}
              style={{
                display: "flex",
                justifyContent: isMine ? "flex-end" : "flex-start",
                marginBottom: "10px",
              }}
            >
              <div
                style={{
                  maxWidth: "65%",
                  background: isMine ? "#dcf8c6" : "#fff",
                  padding: "8px 12px",
                  borderRadius: "10px",
                  boxShadow: "0 1px 1px rgba(0,0,0,0.1)",
                }}
              >
                {!isMine && (
                  <div
                    style={{
                      fontSize: "0.75em",
                      color: "#555",
                      marginBottom: 2,
                    }}
                  >
                    {msg.sender_name}
                    {onlineUsers.includes(msg.sender_id) && (
                      <span style={{ color: "green", marginLeft: 5 }}>
                        ●
                      </span>
                    )}
                  </div>
                )}

                <div>{msg.text}</div>

                <div
                  style={{
                    fontSize: "0.7em",
                    color: "#777",
                    textAlign: "right",
                    marginTop: 2,
                  }}
                >
                  {new Date(msg.timestamp).toLocaleTimeString()}
                </div>
              </div>
            </div>
          );
        })}

        {typingUsers.length > 0 && (
          <div style={{ fontStyle: "italic", color: "#555" }}>
            {typingUsers.join(", ")} typing...
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Input bar */}
      <div
        style={{
          display: "flex",
          padding: "10px",
          background: "#fff",
          borderTop: "1px solid #ddd",
        }}
      >
        <input
          type="text"
          placeholder="Type a message..."
          style={{
            flex: 1,
            padding: "10px",
            borderRadius: "20px",
            border: "1px solid #ccc",
            outline: "none",
          }}
          onChange={() => {
            sendTyping(true);
            clearTimeout(typingTimeoutRef.current);
            typingTimeoutRef.current = setTimeout(
              () => sendTyping(false),
              1500
            );
          }}
          onBlur={() => sendTyping(false)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              if (e.target.value.trim()) {
                sendMessage(e.target.value);
                e.target.value = "";
              }
              sendTyping(false);
            }
          }}
        />
      </div>
    </div>
  );
}

export default GroupChatWindow;