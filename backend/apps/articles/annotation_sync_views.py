import time
import uuid
from typing import Dict, List
from django.db import transaction
from django.utils import timezone
from django.shortcuts import get_object_or_404
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework import permissions, status

from apps.articles.models import Article, ArticleInlineAnnotation, ArticleInlineAnnotationReply
from apps.articles.serializers import (
    ArticleInlineAnnotationSerializer,
    ArticleInlineAnnotationReplySerializer,
)
from apps.articles.annotation_views import get_article_by_slug_or_id
from apps.notifications.dispatchers import DiscussionNotificationDispatcher

# Ephemeral in-memory typing registry: article_id -> Dict[session_key, typist_dict]
TYPING_REGISTRY: Dict[str, Dict[str, dict]] = {}


def clean_and_get_typists(article_id: str) -> List[dict]:
    """
    Purge typists whose keystroke beacon has expired (> 4.0s) and return active list.
    """
    now = time.time()
    room_typists = TYPING_REGISTRY.setdefault(article_id, {})
    # Filter expired
    expired_keys = [k for k, v in room_typists.items() if v.get("expires_at", 0) < now]
    for k in expired_keys:
        room_typists.pop(k, None)

    return list(room_typists.values())


class ArticleAnnotationTypingBeaconView(APIView):
    """
    Heartbeat beacon endpoint broadcasting or clearing a user's typing presence
    on a specific inline discussion thread.
    URL: POST /api/v1/articles/<slug_or_id>/annotations/typing/
    """
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, slug_or_id):
        article = get_article_by_slug_or_id(slug_or_id)
        article_key = str(article.id)

        annotation_id = request.data.get("annotation_id")
        raw_is_typing = request.data.get("is_typing", True)
        if isinstance(raw_is_typing, str):
            is_typing = raw_is_typing.lower() in ("true", "1", "t", "yes")
        else:
            is_typing = bool(raw_is_typing)

        if not annotation_id:
            return Response(
                {"detail": "annotation_id is required."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        session_key = f"{request.user.id}_{annotation_id}"
        room_typists = TYPING_REGISTRY.setdefault(article_key, {})

        if is_typing:
            room_typists[session_key] = {
                "annotation_id": str(annotation_id),
                "user_id": str(request.user.id),
                "username": request.user.username,
                "full_name": request.user.full_name or request.user.username,
                "expires_at": time.time() + 4.0,
            }
        else:
            room_typists.pop(session_key, None)

        active = clean_and_get_typists(article_key)
        return Response({
            "status": "ok",
            "active_typists": active,
        }, status=status.HTTP_200_OK)


class ArticleAnnotationLiveSyncView(APIView):
    """
    High-efficiency synchronization polling endpoint returning delta updates
    (new/updated annotations and active typing presence) since a given timestamp.
    URL: GET /api/v1/articles/<slug_or_id>/annotations/sync/
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, slug_or_id):
        article = get_article_by_slug_or_id(slug_or_id)
        article_key = str(article.id)

        since_str = request.query_params.get("since")
        annotations_qs = ArticleInlineAnnotation.objects.filter(article=article)

        if since_str:
            try:
                since_dt = timezone.datetime.fromisoformat(since_str.replace("Z", "+00:00"))
                annotations_qs = annotations_qs.filter(updated_at__gt=since_dt)
            except Exception:
                pass

        serialized_annotations = ArticleInlineAnnotationSerializer(
            annotations_qs.select_related("author", "resolved_by").order_by("created_at"),
            many=True,
            context={"request": request},
        ).data

        active_typists = clean_and_get_typists(article_key)

        return Response({
            "server_time": timezone.now().isoformat(),
            "active_typists": active_typists,
            "annotations": serialized_annotations,
        }, status=status.HTTP_200_OK)


class ArticleAnnotationBatchSyncView(APIView):
    """
    Offline-resilient batch synchronization endpoint.
    Processes queued offline operations (create_annotation, create_reply, resolve, reopen)
    in a single atomic transaction and maps temporary client IDs to server UUIDs.
    URL: POST /api/v1/articles/<slug_or_id>/annotations/batch-sync/
    """
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, slug_or_id):
        article = get_article_by_slug_or_id(slug_or_id)
        operations = request.data.get("operations", [])
        if not isinstance(operations, list):
            return Response({"detail": "operations must be a list."}, status=status.HTTP_400_BAD_REQUEST)

        client_id_map = {}
        processed_count = 0

        with transaction.atomic():
            for op in operations:
                client_id = op.get("client_id")
                action = op.get("action")
                data = op.get("data", {})

                if action == "create_annotation":
                    annotation_data = data.copy()
                    annotation_data["article"] = article.id
                    serializer = ArticleInlineAnnotationSerializer(
                        data=annotation_data, context={"request": request}
                    )
                    if serializer.is_valid():
                        ann = serializer.save(article=article, author=request.user)
                        if client_id:
                            client_id_map[client_id] = str(ann.id)
                        processed_count += 1
                        try:
                            DiscussionNotificationDispatcher.dispatch_annotation_created(ann, request.user)
                        except Exception:
                            pass

                elif action == "create_reply":
                    ann_id = op.get("annotation_id") or data.get("annotation_id")
                    if ann_id in client_id_map:
                        ann_id = client_id_map[ann_id]

                    content = data.get("content", "").strip()
                    parent_id = data.get("parent_id")
                    if parent_id and parent_id in client_id_map:
                        parent_id = client_id_map[parent_id]

                    if ann_id and content:
                        try:
                            ann = ArticleInlineAnnotation.objects.get(id=ann_id, article=article)
                            parent = None
                            if parent_id:
                                parent = ArticleInlineAnnotationReply.objects.filter(
                                    id=parent_id, annotation=ann
                                ).first()
                            reply = ArticleInlineAnnotationReply.objects.create(
                                annotation=ann,
                                author=request.user,
                                parent=parent,
                                content=content,
                            )
                            if client_id:
                                client_id_map[client_id] = str(reply.id)
                            processed_count += 1
                            try:
                                DiscussionNotificationDispatcher.dispatch_reply_created(reply, request.user)
                            except Exception:
                                pass
                        except ArticleInlineAnnotation.DoesNotExist:
                            pass

                elif action in ["resolve", "reopen"]:
                    ann_id = op.get("annotation_id")
                    if ann_id in client_id_map:
                        ann_id = client_id_map[ann_id]
                    if ann_id:
                        try:
                            ann = ArticleInlineAnnotation.objects.get(id=ann_id, article=article)
                            if action == "resolve":
                                ann.resolve(request.user)
                                try:
                                    DiscussionNotificationDispatcher.dispatch_annotation_resolved(ann, request.user)
                                except Exception:
                                    pass
                            else:
                                ann.reopen()
                            processed_count += 1
                        except ArticleInlineAnnotation.DoesNotExist:
                            pass

        all_current = ArticleInlineAnnotationSerializer(
            ArticleInlineAnnotation.objects.filter(article=article)
            .select_related("author", "resolved_by")
            .order_by("created_at"),
            many=True,
            context={"request": request},
        ).data

        return Response({
            "status": "success",
            "processed_count": processed_count,
            "client_id_map": client_id_map,
            "annotations": all_current,
        }, status=status.HTTP_200_OK)
