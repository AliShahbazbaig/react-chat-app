import React, { useEffect, useState, useRef } from "react";
import ChatWindow from "./Chat";

function Chats() {
  const [conversations, setConversations] = useState([]);
  const [selectedConversation, setSelectedConversation] = useState(null);
  const [loading, setLoading] = useState(true);

  const socketRef = useRef(null);
  const selectedConversationRef = useRef(selectedConversation);

  // Keep ref updated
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

    const ws = new WebSocket(`ws://127.0.0.1:8000/ws/direct-chat-overview/?token=${token}`);
    socketRef.current = ws;

    ws.onopen = () => console.log("Overview WebSocket connected");
    ws.onclose = () => console.log("Overview WebSocket disconnected");
    ws.onerror = (e) => console.error("Overview WebSocket error", e);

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
                    unread_count_user2:
                      selectedConversationRef.current?.id === data.conversation_id
                        ? 0
                        : data.unread_count,
                  }
                : c
            );
          }

          // New conversation
          return [
            ...prev,
            {
              id: data.conversation_id,
              other_user: {
                id: data.other_user_id,
                email: data.other_user_email || "",
                first_name: data.other_user_first_name || "User",
                last_name: data.other_user_last_name || "",
                is_online: data.other_user_active || false,
              },
              last_message: {
                text: data.message,
                sender_name: data.sender_name,
                timestamp: data.timestamp,
              },
              unread_count_user2: data.unread_count || 0,
            },
          ];
        });

        setLoading(false);
      } else if (data.type === "user_status") {
        setConversations((prev) =>
          prev.map((conv) =>
            conv.other_user.id === data.user_id
              ? {
                  ...conv,
                  other_user: {
                    ...conv.other_user,
                    is_online: data.status === "online",
                  },
                }
              : conv
          )
        );
      }
    };

    return () => {
      if (ws.readyState === WebSocket.OPEN) ws.close();
    };
  }, []);

  // ====================== Handle conversation select ======================
  const handleSelectConversation = (conv) => {
    setSelectedConversation(conv);

    // Reset unread count
    setConversations((prev) =>
      prev.map((c) =>
        c.id === conv.id ? { ...c, unread_count_user2: 0 } : c
      )
    );
  };

  // ====================== Callback from ChatWindow ======================
  const handleNewMessage = (conversationId, message, sender_name, timestamp) => {
    // Update overview last_message immediately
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

  if (loading) return <p className="text-center mt-4">Loading...</p>;

  return (
    <div className="flex h-screen">
      {/* LEFT: Conversations */}
      <div className="w-1/3 border-r border-gray-200 dark:border-gray-700 overflow-y-auto p-2">
        {conversations.map((conv) => {
          const user = conv.other_user;
          const lastMessage = conv.last_message;

          return (
            <div
              key={conv.id}
              onClick={() => handleSelectConversation(conv)}
              className={`flex items-center justify-between px-4 py-3 mb-3 rounded-xl shadow hover:shadow-lg transition cursor-pointer w-full ${
                selectedConversation?.id === conv.id
                  ? "bg-blue-50 dark:bg-gray-800"
                  : "bg-white dark:bg-gray-900"
              }`}
            >
              <div className="flex-shrink-0">
                <div className="w-12 h-12 rounded-full bg-gray-300 dark:bg-gray-600 flex items-center justify-center text-gray-700 dark:text-gray-200 font-bold text-lg">
                  {(user?.first_name || "U")[0]}
                </div>
              </div>

              <div className="flex-1 ml-4">
                <div className="flex justify-between items-center">
                  <h3 className="text-md font-semibold text-gray-900 dark:text-gray-100 flex items-center">
                    {user?.first_name || "User"} {user?.last_name || ""}
                    {user?.is_online && (
                      <span className="ml-2 w-2 h-2 bg-green-500 rounded-full inline-block" />
                    )}
                  </h3>

                  {lastMessage && (
                    <span className="text-xs text-gray-400">
                      {new Date(lastMessage.timestamp).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                  )}
                </div>

                <p className="text-sm text-gray-600 dark:text-gray-300 truncate">
                  {lastMessage
                    ? `${lastMessage.sender_name}: ${lastMessage.text}`
                    : "No messages yet"}
                </p>
              </div>

              {conv.unread_count_user2 > 0 && (
                <div className="ml-2 flex-shrink-0">
                  <span className="px-2 py-1 text-xs font-semibold text-white bg-blue-500 rounded-full">
                    {conv.unread_count_user2}
                  </span>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* RIGHT: ChatWindow */}
      <div className="w-2/3 flex flex-col">
        {selectedConversation ? (
          <ChatWindow
            conversationId={selectedConversation.id}
            otherUserId={selectedConversation.other_user.id}
            onNewMessage={handleNewMessage} // ✅ notify Chats.jsx
          />
        ) : (
          <div className="h-full flex items-center justify-center text-gray-400">
            Select a conversation
          </div>
        )}
      </div>
    </div>
  );
}

export default Chats;