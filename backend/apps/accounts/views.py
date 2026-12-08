"""Views for WeChat login, JWT refresh, current user profile, and avatar upload."""
from drf_spectacular.utils import extend_schema
from rest_framework import generics, permissions, status
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.views import TokenRefreshView

from .serializers import UserProfileSerializer, WeChatLoginSerializer
from .services import (
    delete_user_account,
    exchange_wechat_code,
    get_or_create_wechat_user,
    issue_tokens_for_user,
    save_user_avatar,
)


class WeChatLoginView(APIView):
    """WeChat Mini Program wx.login() -> stateless JWT access & refresh."""

    permission_classes = [permissions.AllowAny]
    authentication_classes = []

    @extend_schema(request=WeChatLoginSerializer, responses={200: UserProfileSerializer})
    def post(self, request):
        serializer = WeChatLoginSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        wx_info = exchange_wechat_code(serializer.validated_data["code"])
        user, is_new = get_or_create_wechat_user(
            openid=wx_info["openid"],
            unionid=wx_info.get("unionid"),
            nickname=serializer.validated_data.get("nickname", ""),
            avatar_url=serializer.validated_data.get("avatar_url", ""),
        )
        tokens = issue_tokens_for_user(user)
        return Response(
            {
                **tokens,
                "is_new_user": is_new,
                "user": UserProfileSerializer(user, context={"request": request}).data,
            },
            status=status.HTTP_200_OK,
        )


class StatelessTokenRefreshView(TokenRefreshView):
    """Stateless JWT refresh endpoint."""

    permission_classes = [permissions.AllowAny]
    authentication_classes = []


class CurrentUserView(generics.RetrieveUpdateDestroyAPIView):
    """Get, update, or permanently cancel/delete the authenticated user's account."""

    serializer_class = UserProfileSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_object(self):
        return self.request.user

    def put(self, request, *args, **kwargs):
        return self.partial_update(request, *args, **kwargs)

    def destroy(self, request, *args, **kwargs):
        delete_user_account(request.user)
        return Response(status=status.HTTP_204_NO_CONTENT)


class UserAvatarUploadView(APIView):
    """Upload WeChat-chosen or custom avatar image via multipart/form-data (wx.uploadFile)."""

    permission_classes = [permissions.IsAuthenticated]
    parser_classes = [MultiPartParser, FormParser]

    @extend_schema(responses={200: UserProfileSerializer})
    def post(self, request):
        uploaded_file = request.FILES.get("file") or request.FILES.get("avatar")
        save_user_avatar(request.user, uploaded_file)
        serializer = UserProfileSerializer(request.user, context={"request": request})
        return Response(serializer.data, status=status.HTTP_200_OK)
