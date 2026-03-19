import json
from channels.generic.websocket import AsyncWebsocketConsumer
from asgiref.sync import sync_to_async
from django.contrib.auth.models import AnonymousUser
from django.contrib.auth import get_user_model
from django.db.models import Q
from .models import Conversation, Message, PersonalMessage
from channels.db import database_sync_to_async
from django.db import transaction

User = get_user_model()



class DirectChatConsumer(AsyncWebsocketConsumer):

    async def connect(self):
        self.user = self.scope.get("user")
        if not self.user or isinstance(self.user, AnonymousUser):
            await self.close(code=4001)
            return

        self.conversation_id = int(self.scope["url_route"]["kwargs"]["conversation_id"])

        # Verify conversation exists and is direct and user is participant
        if not await self.is_user_allowed_direct():
            await self.close(code=4003)
            return

        self.room_group_name = f"direct_chat_{self.conversation_id}"

        await self.set_user_online()

        # join group
        await self.channel_layer.group_add(self.room_group_name, self.channel_name)

        # presence tracking
        if not hasattr(self.channel_layer, "online_users_by_conversation"):
            self.channel_layer.online_users_by_conversation = {}
        online = self.channel_layer.online_users_by_conversation.setdefault(self.conversation_id, set())
        online.add(self.user.id)

        await self.accept()

        user_name = await self.get_sender_name()

        await self.channel_layer.group_send(self.room_group_name, {
            "type": "user_status",
            "status": "online",
            "user_id": self.user.id,
            "user_name": user_name,
        })
        
        # Notify direct-chat-overview groups about presence
        try:
            partners = await self.get_conversation_partners()
            # notify this user's own overview group
            await self.channel_layer.group_send(f"direct_chat_overview_{self.user.id}", {
                "type": "user_status",
                "status": "online",
                "user_id": self.user.id,
                "user_name": user_name,
            })
            for p in partners:
                if p and p.id != self.user.id:
                    await self.channel_layer.group_send(f"direct_chat_overview_{p.id}", {
                        "type": "user_status",
                        "status": "online",
                        "user_id": self.user.id,
                        "user_name": user_name,
                    })
        except Exception:
            pass

    async def disconnect(self, close_code):
        try:
            if hasattr(self.channel_layer, "online_users_by_conversation"):
                online = self.channel_layer.online_users_by_conversation.get(self.conversation_id, set())
                online.discard(self.user.id)

            await self.set_user_offline()
            await self.channel_layer.group_discard(self.room_group_name, self.channel_name)

            user_name = await self.get_sender_name()
            await self.channel_layer.group_send(self.room_group_name, {
                "type": "user_status",
                "status": "offline",
                "user_id": self.user.id,
                "user_name": user_name,
            })
        except Exception:
            return

        # Notify direct-chat-overview groups about offline
        try:
            partners = await self.get_conversation_partners()
            await self.channel_layer.group_send(f"direct_chat_overview_{self.user.id}", {
                "type": "user_status",
                "status": "offline",
                "user_id": self.user.id,
                "user_name": user_name,
            })
            for p in partners:
                if p and p.id != self.user.id:
                    await self.channel_layer.group_send(f"direct_chat_overview_{p.id}", {
                        "type": "user_status",
                        "status": "offline",
                        "user_id": self.user.id,
                        "user_name": user_name,
                    })
        except Exception:
            pass

    async def receive(self, text_data):
        try:
            data = json.loads(text_data)
        except json.JSONDecodeError:
            await self.send(json.dumps({"error": "Invalid JSON"}))
            return

        event_type = data.get("type")
        if event_type == "new_message":
            await self.handle_new_message_direct(data)
        elif event_type in ("typing_start", "typing_stop"):
            status = "start" if event_type == "typing_start" else "stop"
            await self.channel_layer.group_send(self.room_group_name, {
                "type": "typing_event",
                "status": status,
                "user_id": self.user.id,
                "user_name": await self.get_sender_name(),
            })
        elif event_type=="mark_read":
            message_ids = data.get("message_ids",[])
            if message_ids:
                await self.mark_messages_read(message_ids)

    async def chat_message(self, event):
        await self.send(json.dumps(event))

    async def user_status(self, event):
        await self.send(json.dumps(event))

    async def typing_event(self, event):
        if event.get("user_id") == self.user.id:
            return
        await self.send(json.dumps(event))
    async def messages_read(self, event):
        await self.send(json.dumps(event))
    
    async def mark_messages_read(self, message_ids):
        success=await self._mark_messages_read_in_db(message_ids)

        if success:
            await self.channel_layer.group_send(self.room_group_name, {
                "type": "messages_read",
                "message_ids": message_ids,
                "reader_id": self.user.id,
            })

    @sync_to_async
    def get_sender_name(self):
        return self.user.get_full_name() or self.user.email

    @sync_to_async
    def is_user_allowed_direct(self):
        try:
            conv = Conversation.objects.get(id=self.conversation_id)
            return conv.conversation_type == "direct" and (self.user == conv.user1 or self.user == conv.user2)
        except Conversation.DoesNotExist:
            return False

    async def handle_new_message_direct(self, data):
        message_text = (data.get("message") or "").strip()
        if not message_text:
            return

        msg = await self.save_direct_message(message_text)
        if not msg:
            return

        sender_name = await self.get_sender_name()
        await self.channel_layer.group_send(self.room_group_name, {
            "type": "chat_message",
            "id": msg.id,
            "message": getattr(msg, "message", ""),
            "sender_id": self.user.id,
            "sender_name": sender_name,
            "timestamp": getattr(msg, "timestamp", None).isoformat() if getattr(msg, "timestamp", None) else None,
            "conversation_id": self.conversation_id,
            "is_read": False,
        })
        # Notify direct-chat-overview groups so overview UIs update their last-message
        try:
            partners = await self.get_conversation_partners()
            for p in partners:
                if not p:
                    continue
                unread_count=await sync_to_async(lambda: Conversation.objects.get(id=self.conversation_id).get_unread_count_for_user(p))()
            payload = {
                "type": "last_message", 
                "message": getattr(msg, "message", ""),
                "timestamp": getattr(msg, "timestamp", None).isoformat() if getattr(msg, "timestamp", None) else None,
                "sender_id": self.user.id,
                "sender_name": sender_name,
                "conversation_id": self.conversation_id,
                "other_user_id": p.id,
                "unread_count": unread_count,
            }
            await self.channel_layer.group_send(f"direct_chat_overview_{p.id}", payload)
        except Exception:
            pass

    @sync_to_async
    def save_direct_message(self, message_text):
        try:
            conv = Conversation.objects.get(id=self.conversation_id)
            if conv.conversation_type != "direct":
                return None
            receiver = conv.user2 if self.user == conv.user1 else conv.user1
            with transaction.atomic():
                msg = PersonalMessage.objects.create(sender=self.user, receiver=receiver, message=message_text)
                conv.increment_unread_for_receiver(self.user)
                conv.last_message = message_text
                conv.last_message_time = msg.timestamp
                conv.last_message_sender = self.user
                conv.save()
            return msg
        except Conversation.DoesNotExist:
            return None

    @sync_to_async
    def get_conversation_partners(self):
        try:
            conv = Conversation.objects.get(id=self.conversation_id)
            if conv.conversation_type != "direct":
                return []
            return [conv.user1, conv.user2]
        except Conversation.DoesNotExist:
            return []
        
    @database_sync_to_async
    def _mark_messages_read_in_db(self, message_ids):
        if not message_ids:
            return False
        
        
        try:
            updated_count = PersonalMessage.objects.filter(
                id__in=message_ids,
                receiver=self.user,  # Only messages sent TO this user
                is_read=False  # Only update unread messages
            ).update(is_read=True)
            
            
            if updated_count > 0:
                try:
                    conversation = Conversation.objects.get(id=self.conversation_id)
                    
                    conversation.reset_unread_for_user(self.user)
                    
                    conversation.refresh_from_db()
            
                    return True
                except Conversation.DoesNotExist:
                    return False
            return False
            
        except Exception as e:
            return False

    @database_sync_to_async
    def set_user_offline(self):
        User = get_user_model()
        try:
            user = User.objects.get(id=self.user.id)
            user.is_online = False
            user.save(update_fields=["is_online"])
        except User.DoesNotExist:
            pass

    @database_sync_to_async
    def set_user_online(self):
        User = get_user_model()
        try:
            user = User.objects.get(id=self.user.id)
            user.is_online = True
            user.save(update_fields=["is_online"])
        except User.DoesNotExist:
            pass




class GroupChatConsumer(AsyncWebsocketConsumer):
    async def connect(self):
        self.user = self.scope.get("user")
        if not self.user or self.user.is_anonymous:
            await self.close(code=4001)
            return

        self.conversation_id = int(self.scope['url_route']['kwargs']['group_id'])

        # Check if user is a participant
        if not await self.check_membership(self.user.id, self.conversation_id):
            await self.close(code=403)
            return

        self.group_name = f"group_chat_{self.conversation_id}"
        await self.channel_layer.group_add(self.group_name, self.channel_name)

        # Track online users
        if not hasattr(self.channel_layer, "online_users_by_group"):
            self.channel_layer.online_users_by_group = {}
        online = self.channel_layer.online_users_by_group.setdefault(self.conversation_id, set())
        online.add(self.user.id)

        await self.accept()

        # Notify group that user is online
        await self.channel_layer.group_send(
            self.group_name,
            {
                "type": "user_status",
                "status": "online",
                "user_id": self.user.id,
                "user_name": await self.get_sender_name(),
            },
        )

    async def disconnect(self, close_code):
        try:
            if hasattr(self.channel_layer, "online_users_by_group"):
                online = self.channel_layer.online_users_by_group.get(self.conversation_id, set())
                online.discard(self.user.id)

            await self.channel_layer.group_discard(self.group_name, self.channel_name)

            # Notify group that user is offline
            await self.channel_layer.group_send(
                self.group_name,
                {
                    "type": "user_status",
                    "status": "offline",
                    "user_id": self.user.id,
                    "user_name": await self.get_sender_name(),
                },
            )
        except Exception:
            pass

    async def receive(self, text_data):
        try:
            data = json.loads(text_data)
        except json.JSONDecodeError:
            await self.send(json.dumps({"error": "Invalid JSON"}))
            return

        event_type = data.get("type")
        if event_type == "new_message":
            await self.handle_new_group_message(data)
        # elif event_type in ("typing_start", "typing_stop"):
        #     status = "start" if event_type == "typing_start" else "stop"
        #     await self.channel_layer.group_send(
        #         self.group_name,
        #         {
        #             "type": "typing_event",
        #             "status": status,
        #             "user_id": self.user.id,
        #             "user_name": await self.get_sender_name(),
        #         },
        #     )
        elif event_type == "mark_read":
            message_ids = data.get("message_ids", [])
            if message_ids:
                await self.mark_messages_read(message_ids)

    # ---------------- Event Handlers ----------------
    async def chat_message(self, event):
        await self.send(json.dumps(event))

    async def user_status(self, event):
        await self.send(json.dumps(event))

    # async def typing_event(self, event):
    #     if event.get("user_id") == self.user.id:
    #         return
    #     await self.send(json.dumps(event))

    async def messages_read(self, event):
        await self.send(json.dumps(event))

    # ---------------- Read Messages ----------------
    async def mark_messages_read(self, message_ids):
        """
        Marks messages as read in DB and broadcasts to the group
        """
        success = await self._mark_group_messages_read_in_db(message_ids)
        if success:
            await self.channel_layer.group_send(
                self.group_name,
                {
                    "type": "messages_read",
                    "message_ids": message_ids,
                    "reader_id": self.user.id,
                },
            )

    @database_sync_to_async
    def _mark_group_messages_read_in_db(self, message_ids):
        if not message_ids:
            return False

        try:
            conversation = Conversation.objects.get(id=self.conversation_id)

            # Get messages in this group not read by this user
            messages = Message.objects.filter(
                id__in=message_ids,
                conversation=conversation
            ).exclude(read_by=self.user)

            updated_count = 0
            for msg in messages:
                msg.read_by.add(self.user)
                updated_count += 1

            if updated_count > 0:
                conversation.reset_group_unread_for_user(self.user)

            return updated_count > 0

        except Conversation.DoesNotExist:
            return False
        except Exception as e:
            return False

    # ---------------- Message Handling ----------------
    async def handle_new_group_message(self, data):
        message_text = (data.get("message") or "").strip()
        if not message_text:
            return

        message = await self.create_group_message(self.conversation_id, self.user.id, message_text)
        sender_name = await self.get_sender_name()

        # Broadcast message to group
        await self.channel_layer.group_send(
            self.group_name,
            {
                "type": "chat_message",
                "id": message.id,
                "message": message.text,
                "sender_id": self.user.id,
                "sender_name": sender_name,
                "timestamp": message.timestamp.isoformat(),
                "conversation_id": self.conversation_id,
                "is_read": False,
            }
        )

        try:
        # Notify group overview
            participants = await self.get_group_participants()
            for p in participants:
                unread_count = await sync_to_async(lambda: Conversation.objects.get(id=self.conversation_id).get_group_unread_count(p))()
                overview_payload = {
                    "type": "last_message",
                    "conversation_id": self.conversation_id,
                    "message": message.text,
                    "timestamp": message.timestamp.isoformat(),
                    "sender_id": self.user.id,
                    "sender_name": sender_name,
                    "conversation_type": "group",
                    "unread_count": unread_count,
                }
                await self.channel_layer.group_send(f"group_chat_overview_{p.id}", overview_payload)
        except Exception:
                pass
        

    # ---------------- Database Helpers ----------------
    @database_sync_to_async
    def check_membership(self, user_id, conversation_id):
        return Conversation.objects.filter(
            id=conversation_id,
            conversation_type='group',
            participants__id=user_id
        ).exists()

    @database_sync_to_async
    def create_group_message(self, conversation_id, user_id, text):
        conversation = Conversation.objects.get(id=conversation_id)
        user = User.objects.get(id=user_id)
        with transaction.atomic():
            message = Message.objects.create(
                conversation=conversation,
                sender=user,
                text=text
            )

            # Update last message info and unread counts
            conversation.last_message = text
            conversation.last_message_time = message.timestamp
            conversation.last_message_sender = user
            conversation.increment_group_unread_for_all(user)
            conversation.save()

        return message

    @database_sync_to_async
    def get_group_participants(self):
        conversation = Conversation.objects.get(id=self.conversation_id)
        return list(conversation.participants.all())

    @database_sync_to_async
    def get_sender_name(self):
        return self.user.get_full_name() or self.user.email

class DirectChatOverviewConsumer(AsyncWebsocketConsumer):

    async def connect(self):
        self.user = self.scope.get("user")
        if not self.user or isinstance(self.user, AnonymousUser):
            await self.close(code=4001)
            return

        # Use a unique group for this user's direct chat overview
        self.group_name = f"direct_chat_overview_{self.user.id}"

        # Join the group
        await self.channel_layer.group_add(self.group_name, self.channel_name)

        await self.accept()

        # Send last messages initially
        messages = await self.get_all_direct_last_messages()
        for msg in messages:
            await self.send(json.dumps({
                "type": "last_message",
                **msg
            }))

        # Optional: notify this user’s own presence
        await self.channel_layer.group_send(
            self.group_name,
            {
                "type": "user_status",
                "status": "online",
                "user_id": self.user.id,
                "user_name": await self.get_sender_name(),
            }
        )

    async def disconnect(self, close_code):
        await self.channel_layer.group_discard(self.group_name, self.channel_name)

        # Notify that this user went offline
        await self.channel_layer.group_send(
            self.group_name,
            {
                "type": "user_status",
                "status": "offline",
                "user_id": self.user.id,
                "user_name": await self.get_sender_name(),
            }
        )

    # ---------------- SEND EVENTS ----------------

    async def user_status(self, event):
        """
        Receives user_status events from the channel layer
        and forwards them to the frontend.
        """
        await self.send(json.dumps({
            "type": "user_status",
            "status": event.get("status"),
            "user_id": event.get("user_id"),
            "user_name": event.get("user_name", "Unknown User")
        }))

    async def last_message(self, event):
        # event will be sent by chat consumers when a new last-message appears
        await self.send(json.dumps({
            "type": "last_message",
            "conversation_id": event.get("conversation_id"),
            "message": event.get("message"),
            "timestamp": event.get("timestamp"),
            "sender_id": event.get("sender_id"),
            "sender_name": event.get("sender_name"),
        }))

    # ---------------- HELPERS ----------------

    @sync_to_async
    def get_sender_name(self):
        return self.user.get_full_name() or self.user.email

    @sync_to_async
    def get_all_direct_last_messages(self):
        """
        Get last message for all direct conversations of this user,
        including whether the other user is currently online.
        """
        results = []
        conversations = Conversation.objects.filter(
            conversation_type="direct"
        ).filter(
            Q(user1=self.user) | Q(user2=self.user)
        ).order_by("-last_message_time")

        # Map of conversation_id -> set of online user IDs
        online_map = getattr(self.channel_layer, "online_users_by_conversation", {})

        for conv in conversations:
            other_user = conv.get_other_user(self.user)
            conv_online = online_map.get(conv.id, set())

            results.append({
                "conversation_id": conv.id,
                "message": conv.last_message or "",
                "timestamp": conv.last_message_time.isoformat() if conv.last_message_time else None,
                "sender_id": conv.last_message_sender.id if conv.last_message_sender else None,
                "sender_name": conv.last_message_sender.get_full_name() or conv.last_message_sender.email or f"User {conv.last_message_sender.id}" if conv.last_message_sender else None,
                "other_user_id": other_user.id if other_user else None,
                "other_user_first_name": other_user.first_name if other_user else None,
                "other_user_last_name": other_user.last_name if other_user else None,
                "other_user_email": other_user.email if other_user else None,
                "other_user_active": other_user.id in conv_online if other_user else False,
                "unread_count": conv.get_unread_count_for_user(self.user)
            })

        return results    
class GroupActiveUserConsumer(AsyncWebsocketConsumer):

    async def connect(self):

        self.user = self.scope.get("user")

        if not self.user or isinstance(self.user, AnonymousUser):
            await self.close(code=4001)
            return

        self.group_id = int(
            self.scope["url_route"]["kwargs"]["group_id"]
        )

        if not await self.check_membership(self.user.id, self.group_id):
            await self.close(code=403)
            return
        
        self.room_group_name = f"group_{self.group_id}_active_users"

        await self.accept()

        # -------- PRESENCE --------
        if not hasattr(self.channel_layer, "online_users_by_group"):
            self.channel_layer.online_users_by_group = {}

        group_online = self.channel_layer.online_users_by_group.setdefault(
            self.group_id, set()
        )
        group_online.add(self.user.id)

        await self.channel_layer.group_add(
            self.room_group_name,
            self.channel_name
        )

        await self.channel_layer.group_send(
            self.room_group_name,
            {"type": "update_active_users"}
        )
        
    async def receive(self, text_data):
        try:
            data = json.loads(text_data)
        except json.JSONDecodeError:
            return

        event_type = data.get("type")

        if event_type in ("typing_start", "typing_stop"):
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
    
    async def disconnect(self, close_code):

        if hasattr(self.channel_layer, "online_users_by_group"):
            group_online = self.channel_layer.online_users_by_group.get(
                self.group_id, set()
            )
            group_online.discard(self.user.id)

        await self.channel_layer.group_discard(
            self.room_group_name,
            self.channel_name
        )

        await self.channel_layer.group_send(
            self.room_group_name,
            {"type": "update_active_users"}
        )

    async def update_active_users(self, event):

        users = await self.get_active_users()

        await self.send(json.dumps({
            "type": "active_users",
            "group_id": self.group_id,
            "active_users": users
        }))
    
    async def typing_event(self, event):
        if event.get("user_id") == self.user.id:
            return

        await self.send(json.dumps({
            "type": "typing_event",
            "status": event["status"],
            "user_id": event["user_id"],
            "user_name": event["user_name"]
        }))

        
    #---------------------- Helpers ----------------
    @database_sync_to_async
    def check_membership(self, user_id, conversation_id):
        return Conversation.objects.filter(
            id=conversation_id,
            conversation_type='group',
            participants__id=user_id
        ).exists()
    
    @database_sync_to_async
    def get_sender_name(self):
        return self.user.get_full_name() or self.user.email

    @database_sync_to_async
    def get_active_users(self):
        conversation = Conversation.objects.get(id=self.group_id)
        group_online = getattr(self.channel_layer, "online_users_by_group", {}).get(self.group_id, set())
        active_users = conversation.participants.filter(id__in=group_online).exclude(id=self.user.id)
        return [
            {
                "id": u.id,
                "name": u.get_full_name() or u.email,
                "image_url": getattr(u, "image_url", "")
            }
            for u in active_users
        ]
class GroupChatOverviewConsumer(AsyncWebsocketConsumer):
    async def connect(self):
        self.user = self.scope.get("user")
        if not self.user or isinstance(self.user, AnonymousUser):
            await self.close(code=4001)
            return
        
        self.group_name = f"group_chat_overview_{self.user.id}"
        await self.accept()  # Accept the connection first
        await self.channel_layer.group_add(self.group_name, self.channel_name)

        all_last_messages = await self.get_all_group_last_messages()

        # Send each group's last message
        for last_msg in all_last_messages:
            await self.send(json.dumps({
                "type": "last_message",
                **last_msg
            }))


    async def disconnect(self, close_code):
        # leave overview group
        try:
            await self.channel_layer.group_discard(self.group_name, self.channel_name)
        except Exception:
            pass

    async def last_message(self, event):
        await self.send(json.dumps(event))
        

    async def user_status(self, event):
        return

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
                "conversation_type": "group",
                "group_name":conv.name,
                "group_img":conv.group_image,
                "unread_count": conv.get_group_unread_count(self.user)
            })

        return results