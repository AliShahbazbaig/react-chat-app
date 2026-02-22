import json
import logging
from channels.generic.websocket import AsyncWebsocketConsumer
from asgiref.sync import sync_to_async
from django.contrib.auth.models import AnonymousUser
from django.contrib.auth import get_user_model
from django.db.models import Q
from .models import Conversation, Message, PersonalMessage

User = get_user_model()
logger = logging.getLogger(__name__)


class ChatConsumer(AsyncWebsocketConsumer):
    async def connect(self):
        """Handle new WebSocket connection."""
        try:
            self.user = self.scope.get("user")
            if not self.user or isinstance(self.user, AnonymousUser):
                logger.warning("Anonymous user attempted WebSocket connection")
                await self.close(code=4001)
                return

            self.conversation_id = int(self.scope["url_route"]["kwargs"]["conversation_id"])
            self.room_group_name = f"chat_{self.conversation_id}"
            if not await self.is_user_allowed():
                logger.warning(f"User {self.user.id} not allowed in conversation {self.conversation_id}")
                await self.close(code=4003)
                return

            await self.channel_layer.group_add(self.room_group_name, self.channel_name)

            await self.channel_layer.group_send(
                self.room_group_name,
                {
                    "type": "user_status",
                    "status": "online",
                    "user_id": self.user.id,
                    "user_name": await self.get_sender_name(),
                }
            )

            await self.accept()
            logger.info(f"User {self.user.id} connected to conversation {self.conversation_id}")

        except Exception as e:
            logger.error(f"Error in WebSocket connect: {str(e)}")
            await self.close(code=4000)

    async def disconnect(self, close_code):
        """Handle WebSocket disconnect."""
        try:
            await self.channel_layer.group_discard(self.room_group_name, self.channel_name)

            await self.channel_layer.group_send(
                self.room_group_name,
                {
                    "type": "user_status",
                    "status": "offline",
                    "user_id": self.user.id,
                    "user_name": await self.get_sender_name(),
                }
            )
            logger.info(f"User {self.user.id} disconnected from conversation {self.conversation_id}")

        except Exception as e:
            logger.error(f"Error in WebSocket disconnect: {str(e)}")

    async def receive(self, text_data):
        try:
            data = json.loads(text_data)
        except json.JSONDecodeError:
            logger.error("Invalid JSON received in WebSocket")
            await self.send(json.dumps({"error": "Invalid JSON format"}))
            return

        try:
            event_type = data.get("type")

            if event_type == "new_message":
                await self.handle_new_message(data)
            elif event_type in ["typing_start", "typing_stop"]:
                await self.handle_typing(event_type)
            elif event_type == "mark_read":
                await self.handle_mark_read(data)

        except Exception as e:
            logger.error(f"Error processing WebSocket message: {str(e)}")
            await self.send(json.dumps({"error": "Error processing message"}))

    # ----------------------
    # Event Handlers
    # ----------------------
    async def handle_new_message(self, data):
        message_text = (data.get("message") or "").strip()
        if not message_text:
            return

        message_obj = await self.save_message(message_text)
        if not message_obj:
            logger.warning("Message could not be saved")
            return

        sender_name = await self.get_sender_name()
        await self.channel_layer.group_send(
            self.room_group_name,
            {
                "type": "chat_message",
                "message_id": message_obj.id,
                "message": getattr(message_obj, "text", "") or getattr(message_obj, "message", ""),
                "sender_id": self.user.id,
                "sender_name": sender_name,
                "timestamp": getattr(message_obj, "timestamp", None).isoformat() if getattr(message_obj, "timestamp", None) else None,
                "conversation_id": self.conversation_id,
            }
        )

    async def handle_typing(self, event_type):
        status = "start" if event_type == "typing_start" else "stop"
        await self.channel_layer.group_send(
            self.room_group_name,
            {
                "type": "typing_event",
                "status": status,
                "user_id": self.user.id,
                "user_name": await self.get_sender_name(),
            }
        )

    async def handle_mark_read(self, data):
        message_ids = data.get("message_ids", [])
        if not message_ids:
            return

        await self.mark_messages_read(message_ids)
        await self.channel_layer.group_send(
            self.room_group_name,
            {
                "type": "read_receipt",
                "message_ids": message_ids,
                "reader_id": self.user.id,
                "reader_name": await self.get_sender_name(),
            }
        )

    # ----------------------
    # WebSocket send events
    # ----------------------
    async def chat_message(self, event):
        await self.send(json.dumps({
            "type": "new_message",
            "id": event["message_id"],
            "message": event["message"],
            "sender_id": event["sender_id"],
            "sender_name": event["sender_name"],
            "timestamp": event["timestamp"],
            "conversation_id": event["conversation_id"],
        }))

    async def user_status(self, event):
        await self.send(json.dumps({
            "type": "user_status",
            "status": event["status"],
            "user_id": event["user_id"],
            "user_name": event.get("user_name", "Unknown User"),
        }))

    async def typing_event(self, event):
        if event["user_id"]== self.user.id:
            return
        await self.send(json.dumps({
            "type": "typing",
            "status": event["status"],
            "user_id": event["user_id"],
            "user_name": event["user_name"],
        }))

    async def read_receipt(self, event):
        await self.send(json.dumps({
            "type": "messages_read",
            "message_ids": event["message_ids"],
            "reader_id": event["reader_id"],
            "reader_name": event["reader_name"],
        }))

    # ----------------------
    # Database operations
    # ----------------------
    @sync_to_async
    def get_sender_name(self):
        return self.user.get_full_name() or self.user.email

    @sync_to_async
    def is_user_allowed(self):
        try:
            conversation = Conversation.objects.get(id=self.conversation_id)
            if conversation.conversation_type == "direct":
                return self.user in [conversation.user1, conversation.user2]
            if conversation.conversation_type == "group":
                return conversation.participants.filter(id=self.user.id).exists()
            return False
        except Conversation.DoesNotExist:
            logger.warning(f"Conversation {self.conversation_id} not found")
            return False
        except Exception as e:
            logger.error(f"Error checking user access: {str(e)}")
            return False

    @sync_to_async
    def save_message(self, message_text):
        print("NEW MESSAGE EVENT RECEIVED")
        try:
            conversation = Conversation.objects.get(id=self.conversation_id)

            # -------- DIRECT CHAT --------
            if conversation.conversation_type == "direct":
                receiver = (
                    conversation.user2
                    if self.user == conversation.user1
                    else conversation.user1
                )

                message = PersonalMessage.objects.create(
                    sender=self.user,
                    receiver=receiver,
                    message=message_text,
                )

                conversation.increment_unread_for_receiver(self.user)
                conversation.save()

                return message

            # -------- GROUP CHAT --------
            elif conversation.conversation_type == "group":
                message = Message.objects.create(
                    conversation=conversation,
                    sender=self.user,
                    text=message_text,
                )

                conversation.increment_group_unread_for_all(self.user)
                conversation.save()

                return message

            else:
                logger.error(f"Unknown conversation type: {conversation.conversation_type}")
                return None

        except Conversation.DoesNotExist:
            logger.error(f"Conversation {self.conversation_id} not found when saving message")
            return None
        except Exception as e:
            logger.error(f"Error saving message: {e}", exc_info=True)
            return None

    @sync_to_async
    def mark_messages_read(self, message_ids):
        try:
            conversation = Conversation.objects.get(id=self.conversation_id)

            if conversation.conversation_type == "direct":
                messages = PersonalMessage.objects.filter(
                    id__in=message_ids, receiver=self.user
                ).filter(
                    Q(sender=conversation.user1, receiver=conversation.user2) |
                    Q(sender=conversation.user2, receiver=conversation.user1)
                )
                updated_count = messages.exclude(is_read=True).update(is_read=True)

                if self.user == conversation.user1:
                    conversation.unread_count_user1 = 0
                elif self.user == conversation.user2:
                    conversation.unread_count_user2 = 0
                conversation.save()
                return updated_count

            # Group messages
            messages = Message.objects.filter(id__in=message_ids, conversation=conversation).exclude(sender=self.user)
            messages.update(is_read=True)
            for msg in messages:
                msg.read_by.add(self.user)
            conversation.reset_group_unread_for_user(self.user)
            return messages.count()

        except Conversation.DoesNotExist:
            logger.error(f"Conversation {self.conversation_id} not found when marking messages as read")
            return 0
        except Exception as e:
            logger.error(f"Error marking messages as read: {str(e)}")
            return 0
        
class DirectChatOverviewConsumer(AsyncWebsocketConsumer):
    async def connect(self):
        self.user = self.scope.get("user")
        if not self.user or isinstance(self.user, AnonymousUser):
            logger.warning("Anonymous user tried to connect to direct chat overview")
            await self.close(code=4001)
            return

        await self.accept()  

        all_last_messages = await self.get_all_direct_last_messages()

        for last_msg in all_last_messages:
            await self.send(json.dumps({
                "type": "last_message",
                **last_msg
            }))

        logger.info(f"User {self.user.id} connected to direct chat overview")

    async def disconnect(self, close_code):
        logger.info(f"User {self.user.id} disconnected from direct chat overview")

    @sync_to_async
    def get_all_direct_last_messages(self):
        results = []

        conversations = Conversation.objects.filter(
            conversation_type='direct',
            participants=self.user
        ).order_by("-last_message_time")

        for conv in conversations:
            other_user = conv.get_other_user(self.user)
            results.append({
                "message": conv.last_message,
                "timestamp": conv.last_message_time.isoformat() if conv.last_message_time else None,
                "sender_id": conv.last_message_sender.id if conv.last_message_sender else None,
                "sender_name": conv.last_message_sender.get_full_name() if conv.last_message_sender else None,
                "other_user_id": other_user.id if other_user else None,
                "other_user_email": other_user.email if other_user else None,
                "other_user_active": False  # You can dynamically check online status
            })

        return results
    
class GroupChatOverviewConsumer(AsyncWebsocketConsumer):
    async def connect(self):
        self.user = self.scope.get("user")
        if not self.user or isinstance(self.user, AnonymousUser):
            logger.warning("Anonymous user tried to connect to group chat overview")
            await self.close(code=4001)
            return

        await self.accept()  # Accept the connection first

        # Fetch all group last messages
        all_last_messages = await self.get_all_group_last_messages()

        # Send each group's last message
        for last_msg in all_last_messages:
            await self.send(json.dumps({
                "type": "last_message",
                **last_msg
            }))

        logger.info(f"User {self.user.id} connected to group chat overview")

    async def disconnect(self, close_code):
        logger.info(f"User {self.user.id} disconnected from group chat overview")

    @sync_to_async
    def get_all_group_last_messages(self):
        results = []

        conversations = Conversation.objects.filter(
            conversation_type='group',
            participants=self.user
        ).order_by("-last_message_time")

        for conv in conversations:
            results.append({
                "message": conv.last_message,
                "timestamp": conv.last_message_time.isoformat() if conv.last_message_time else None,
                "sender_id": conv.last_message_sender.id if conv.last_message_sender else None,
                "sender_name": conv.last_message_sender.get_full_name() if conv.last_message_sender else None,
                "conversation_id": conv.id,
                "conversation_type": "group"
            })

        return results
    
class GroupActiveUserConsumer(AsyncWebsocketConsumer):
    # Initialize attributes to avoid missing attribute errors
    user = None
    group_id = None
    room_group_name = None

    async def connect(self):
        try:
            self.user = self.scope.get("user")
            if not self.user or isinstance(self.user, AnonymousUser):
                logger.warning("Anonymous user tried to connect")
                await self.close(code=4001)
                return

            # Make sure URL route has 'group_id'
            self.group_id = int(self.scope["url_route"]["kwargs"].get("group_id", 0))
            if not self.group_id:
                logger.error("No group_id found in URL route")
                await self.close(code=4002)
                return

            self.room_group_name = f"group_{self.group_id}_active_users"
            await self.accept()

            if not hasattr(self.channel_layer, "online_users_by_group"):
                self.channel_layer.online_users_by_group = {}
            group_online = self.channel_layer.online_users_by_group.setdefault(self.group_id, set())
            group_online.add(self.user.id)

            await self.channel_layer.group_add(self.room_group_name, self.channel_name)

            await self.channel_layer.group_send(self.room_group_name, {"type": "update_active_users"})

        except Exception as e:
            logger.error(f"Error in GroupActiveUserConsumer connect: {str(e)}")
            await self.close(code=4000)

    async def disconnect(self, close_code):
        try:
            if getattr(self, "room_group_name", None):
                await self.channel_layer.group_discard(self.room_group_name, self.channel_name)

            if getattr(self.channel_layer, "online_users_by_group", None) and getattr(self, "group_id", None):
                group_online = self.channel_layer.online_users_by_group.get(self.group_id, set())
                if self.user:
                    group_online.discard(self.user.id)

            if getattr(self, "room_group_name", None):
                await self.channel_layer.group_send(self.room_group_name, {"type": "update_active_users"})

        except Exception as e:
            logger.error(f"Error in GroupActiveUserConsumer disconnect: {str(e)}")

    async def update_active_users(self, event):
        active_users = await self.get_active_users()
        await self.send(json.dumps({
            "type": "active_users",
            "group_id": self.group_id,
            "active_users": active_users
        }))

    @sync_to_async
    def get_active_users(self):
        try:
            conversation = Conversation.objects.get(id=self.group_id)
            if conversation.conversation_type != "group":
                return []

            group_online = getattr(self.channel_layer, "online_users_by_group", {}).get(self.group_id, set())
            active_users = conversation.participants.filter(id__in=group_online).exclude(id=self.user.id)

            result = []
            for u in active_users:
                result.append({
                    "id": u.id,
                    "name": None if getattr(u, "image_url", None) else (u.first_name or u.email),
                    "image_url": getattr(u, "image_url", "") or ""
                })
            return result

        except Conversation.DoesNotExist:
            logger.error(f"Conversation {self.group_id} not found in get_active_users")
            return []