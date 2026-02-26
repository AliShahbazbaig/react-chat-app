import React, { useEffect, useState } from "react";
import axios from "axios";
import { useParams } from "react-router-dom";

function Group_Details() {
  const [group, setGroup] = useState(null);
  const [loading, setLoading] = useState(true);
  const { conversationId } = useParams();
  const token = document.cookie.split("token=")[1]?.split(";")[0];

  useEffect(() => {
    async function fetchGroup() {
      if (!conversationId) return;
      try {
        const response = await axios.get(
          `http://localhost:8000/api/groups/${conversationId}/overview/`,
          {
            headers: { Authorization: `Bearer ${token}` },
          }
        );
        setGroup(response.data);
      } catch (error) {
        console.error("Error fetching group:", error);
      } finally {
        setLoading(false);
      }
    }

    fetchGroup();
  }, [conversationId, token]);

  if (loading) return <div>Loading...</div>;
  if (!group) return <div>No Group Found</div>;

  // Move admin to first
  const sortedParticipants = [
    group.participants.find(p => p.id === group.created_by.id),
    ...group.participants.filter(p => p.id !== group.created_by.id)
  ];

  return (
    <div
      className="group-details"
      style={{
        maxWidth: 500,
        margin: "20px auto",
        padding: "20px",
        border: "1px solid #ccc",
        borderRadius: "10px",
        backgroundColor: "#fafafa",
        fontFamily: "Arial, sans-serif",
      }}
    >
      {/* Header */}
      <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
        <img
          src={group.group_image || "https://via.placeholder.com/100"}
          alt={group.group_name}
          style={{ width: 80, height: 80, borderRadius: "50%", objectFit: "cover" }}
        />
        <h2 style={{ margin: 0 }}>{group.group_name}</h2>
      </div>

      {/* Participants */}
      <h3 style={{ marginTop: 20, marginBottom: 10 }}>Participants</h3>
      <ul style={{ listStyle: "none", padding: 0, maxHeight: 300, overflowY: "auto" }}>
        {sortedParticipants.map(p => (
          <li
            key={p.id}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 10,
              padding: "5px 0",
              borderBottom: "1px solid #eee",
            }}
          >
            <img
              src={`https://ui-avatars.com/api/?name=${p.first_name}&background=random&size=40`}
              alt={p.first_name}
              style={{ width: 40, height: 40, borderRadius: "50%", objectFit: "cover" }}
            />
            <div>
              <span>{p.first_name}</span>
              {p.id === group.created_by.id && (
                <span
                  style={{
                    fontSize: "0.7em",
                    color: "#fff",
                    backgroundColor: "#4caf50",
                    padding: "2px 5px",
                    borderRadius: 5,
                    marginLeft: 5,
                  }}
                >
                  Admin
                </span>
              )}
              <div style={{ fontSize: "0.8em", color: "#555" }}>{p.email}</div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default Group_Details;