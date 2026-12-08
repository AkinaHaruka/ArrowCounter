"""Views for password login, JWT refresh, password change, and user profile."""
from drf_spectacular.utils import extend_schema
from rest_framework import generics, permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.views import TokenRefreshView

from apps.common.permissions import IsPasswordChanged

from .crypto import get_server_public_key_payload
from .serializers import ChangePasswordSerializer, LoginSerializer, UserProfileSerializer
from .services import (
    authenticate_account,
    change_user_password,
    delete_user_account,
    issue_tokens_for_user,
)


class AuthPublicKeyView(APIView):
    """Return server ECDH (P-256) public key for client-side password encryption."""

    permission_classes = [permissions.AllowAny]
    authentication_classes = []

    @extend_schema(summary="获取登录/改密传输加密公钥（ECDH P-256）")
    def get(self, _request):
        return Response(get_server_public_key_payload(), status=status.HTTP_200_OK)


class LoginView(APIView):
    """Authenticate student (student_no) or teacher (username) + password and issue stateless JWT."""

    permission_classes = [permissions.AllowAny]
    authentication_classes = []

    @extend_schema(request=LoginSerializer, responses={200: UserProfileSerializer})
    def post(self, request):
        serializer = LoginSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        user = authenticate_account(
            identifier=serializer.validated_data["username"],
            password=serializer.validated_data["password"],
        )
        tokens = issue_tokens_for_user(user)
        return Response(
            {
                **tokens,
                "must_change_password": user.must_change_password,
                "user": UserProfileSerializer(user, context={"request": request}).data,
            },
            status=status.HTTP_200_OK,
        )


class StatelessTokenRefreshView(TokenRefreshView):
    """Stateless JWT refresh endpoint."""

    permission_classes = [permissions.AllowAny]
    authentication_classes = []


class ChangePasswordView(APIView):
    """Verify old password, update to new password, and clear must_change_password flag."""

    permission_classes = [permissions.IsAuthenticated]

    @extend_schema(request=ChangePasswordSerializer, responses={200: UserProfileSerializer})
    def post(self, request):
        serializer = ChangePasswordSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        change_user_password(
            user=request.user,
            old_password=serializer.validated_data["old_password"],
            new_password=serializer.validated_data["new_password"],
        )
        return Response(
            {
                "detail": "密码修改成功。",
                "must_change_password": False,
                "user": UserProfileSerializer(request.user, context={"request": request}).data,
            },
            status=status.HTTP_200_OK,
        )


class CurrentUserView(generics.RetrieveUpdateDestroyAPIView):
    """Get, update, or permanently cancel/delete the authenticated user's account."""

    serializer_class = UserProfileSerializer

    def get_permissions(self):
        # Allow GET /users/me/ when must_change_password=True so the frontend can inspect the flag
        if self.request.method in permissions.SAFE_METHODS:
            return [permissions.IsAuthenticated()]
        return [permissions.IsAuthenticated(), IsPasswordChanged()]

    def get_object(self):
        return self.request.user

    def put(self, request, *args, **kwargs):
        return self.partial_update(request, *args, **kwargs)

    def destroy(self, request, *args, **kwargs):
        delete_user_account(request.user)
        return Response(status=status.HTTP_204_NO_CONTENT)
