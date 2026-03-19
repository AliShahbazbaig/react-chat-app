import React, { useEffect, useState, useRef } from "react";
import ChatWindow from "./Group_Chat";
import Create_Group from "./Create_Group";
function Groups() {
  const [conversations, setConversations] = useState([]);
  const [selectedConversation, setSelectedConversation] = useState(null);
  const [loading, setLoading] = useState(true);
  const [showCreateGroup,setShowCreateGroup]=useState(false)

  const socketRef = useRef(null);
  const selectedConversationRef = useRef(selectedConversation);

  useEffect(() => {
    selectedConversationRef.current = selectedConversation;
  }, [selectedConversation]);

  // ====================== Overview WS ======================
  useEffect(() => {
    const token = document.cookie
      .split("; ")
      .find((row) => row.startsWith("token="))
      ?.split("=")[1];

    if (!token) return;

    const ws = new WebSocket(
      `ws://127.0.0.1:8000/ws/group/overview/?token=${token}`
    );

    socketRef.current = ws;

    ws.onmessage = (event) => {
      const data = JSON.parse(event.data);

      if (data.type === "last_message") {
        setConversations((prev) => {
          const exists = prev.find((c) => c.id === data.conversation_id);

          if (exists) {
            return prev.map((c) =>
              c.id === data.conversation_id
                ? {
                    ...c,
                    last_message: {
                      text: data.message,
                      sender_name: data.sender_name,
                      timestamp: data.timestamp,
                    },
                    unread_count:
                      selectedConversationRef.current?.id ===
                      data.conversation_id
                        ? 0
                        : data.unread_count,
                  }
                : c
            );
          }

          return [
            ...prev,
            {
              id: data.conversation_id,
              name:data.group_name,
              avatar:data.group_img,
              last_message: {
                text: data.message,
                sender_name: data.sender_name,
                timestamp: data.timestamp,
              },
              unread_count: data.unread_count || 0,
            },
          ];
        });

        setLoading(false);
      }
    };

    return () => {
      if (ws.readyState === WebSocket.OPEN) ws.close();
    };
  }, []);

  // ====================== Select conversation ======================
  const handleSelectConversation = (conv) => {
    setSelectedConversation(conv);

    setConversations((prev) =>
      prev.map((c) =>
        c.id === conv.id ? { ...c, unread_count: 0 } : c
      )
    );
  };

  // ====================== Chat callback ======================
  const handleNewMessage = (
    conversationId,
    message,
    sender_name,
    timestamp
  ) => {
    setConversations((prev) =>
      prev.map((c) =>
        c.id === conversationId
          ? {
              ...c,
              last_message: { text: message, sender_name, timestamp },
            }
          : c
      )
    );
  };

  if (loading)
    return (
      <div style={{ padding: 20, textAlign: "center" }}>
        Loading groups...
      </div>
    );

  return (
    <>
      <div style={{ display: "flex", height: "100vh" }}>
        
        {/* ================= LEFT SIDEBAR ================= */}
        <div
          style={{
            width: "32%",
            borderRight: "1px solid #ddd",
            display: "flex",
            flexDirection: "column",
            background: "#fff",
          }}
        >
          {/* Sidebar Header */}
          <div
            style={{
              padding: "15px",
              borderBottom: "1px solid #eee",
              fontWeight: "bold",
              fontSize: "18px",
            }}
          >
            Groups

              <button
                onClick={() => setShowCreateGroup(true)}
                style={{
                  background: "#2b7cff",
                  color: "white",
                  border: "none",
                  padding: "5px 10px",
                  borderRadius: "5px",
                  cursor: "pointer"
                }}
              >
                + New
              </button>
          </div>

          {/* Conversation List */}
          <div style={{ flex: 1, overflowY: "auto" }}>
            {conversations.map((conv) => {
              const lastMessage = conv.last_message;

              return (
                <div
                  key={conv.id}
                  onClick={() => handleSelectConversation(conv)}
                  style={{
                    display: "flex",
                    padding: "12px 15px",
                    cursor: "pointer",
                    background:
                      selectedConversation?.id === conv.id
                        ? "#e6f0ff"
                        : "transparent",
                    borderBottom: "1px solid #f1f1f1",
                  }}
                  onMouseEnter={(e) =>
                    (e.currentTarget.style.background =
                      selectedConversation?.id === conv.id
                        ? "#e6f0ff"
                        : "#f7f7f7")
                  }
                  onMouseLeave={(e) =>
                    (e.currentTarget.style.background =
                      selectedConversation?.id === conv.id
                        ? "#e6f0ff"
                        : "transparent")
                  }
                >
                  {/* Avatar */}
                  <div
                    style={{
                      width: 48,
                      height: 48,
                      borderRadius: "50%",
                      background: "#ccc",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      fontWeight: "bold",
                      fontSize: "18px",
                      marginRight: 12,
                    }}
                  >
                    {conv.avatar}
                  </div>

                  {/* Text info */}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                      }}
                    >
                      <span style={{ fontWeight: 600 }}>
                        {conv.name}
                      </span>

                      {lastMessage && (
                        <span
                          style={{
                            fontSize: 12,
                            color: "#888",
                          }}
                        >
                          {new Date(
                            lastMessage.timestamp
                          ).toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </span>
                      )}
                    </div>

                    <div
                      style={{
                        fontSize: 14,
                        color: "#666",
                        whiteSpace: "nowrap",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                      }}
                    >
                      {lastMessage
                        ? `${lastMessage.sender_name}: ${lastMessage.text}`
                        : "No messages yet"}
                    </div>
                  </div>

                  {/* Unread badge */}
                  {conv.unread_count > 0 && (
                    <div
                      style={{
                        background: "#2b7cff",
                        color: "#fff",
                        borderRadius: "50%",
                        minWidth: 22,
                        height: 22,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        fontSize: 12,
                        marginLeft: 8,
                      }}
                    >
                      {conv.unread_count}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* ================= RIGHT CHAT ================= */}
        <div style={{ flex: 1, display: "flex", flexDirection: "column" }}>
            {selectedConversation ? (
              <ChatWindow
                conversationId={selectedConversation.id}
                onNewMessage={handleNewMessage}
              />
            ) : (
              <div
                style={{
                  flex: 1,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  color: "#999",
                  fontSize: 18,
                  background: "#ece5dd",
                }}
              >
                Select a group to start chatting
              </div>
            )}
        </div>
      </div>

      {/* CREATE GROUP MODAL */}
      {showCreateGroup && (
        <div
          style={{
            position: "fixed",
            top: 0,
            left: 0,
            width: "100%",
            height: "100%",
            background: "rgba(0,0,0,0.4)",
            display: "flex",
            justifyContent: "center",
            alignItems: "center"
          }}
        >
          <div
            style={{
              background: "white",
              padding: 20,
              borderRadius: 10,
              width: 400
            }}
          >
            <Create_Group close={() => setShowCreateGroup(false)} />
          </div>
        </div>
      )}
    </>
  );
}

export default Groups;