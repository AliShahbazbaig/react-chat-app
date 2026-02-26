"""
WebSocket URL routing for the chats application.

This module defines the URL patterns for WebSocket connections used in real-time
chat functionality. All WebSocket connections require JWT authentication via
query parameter (?token=JWT_HERE).

Endpoints:
    /ws/chat/<conversation_id>/
        - Real-time chat messages for a specific conversation
        - Supports direct messages and group chats
        - Handles typing indicators and read receipts
"""

from django.urls import path
from .consumers import DirectChatConsumer, GroupChatConsumer, DirectChatOverviewConsumer, GroupChatOverviewConsumer, GroupActiveUserConsumer

websocket_urlpatterns = [
    # Chat WebSocket endpoint - supports conversation messaging, typing, and read receipts
    # Accepts both with and without trailing slash
    # Direct chat (1:1) endpoint
    path('ws/chat/direct/<int:conversation_id>/', DirectChatConsumer.as_asgi(), name='ws-direct-chat'),
    path('ws/chat/direct/<int:conversation_id>', DirectChatConsumer.as_asgi()),
    # Group chat endpoint
    path('ws/chat/group/<int:group_id>/', GroupChatConsumer.as_asgi(), name='ws-group-chat'),
    path('ws/chat/group/<int:group_id>', GroupChatConsumer.as_asgi()),
    path('ws/direct-chat-overview/', DirectChatOverviewConsumer.as_asgi(), name='ws-direct-chat-overview'),
    path('ws/group/overview/', GroupChatOverviewConsumer.as_asgi(), name='ws-group-chat-overview'),
    path('ws/chat/group/<int:group_id>/active-users/', GroupActiveUserConsumer.as_asgi(), name='ws-group-active-users'),
]
