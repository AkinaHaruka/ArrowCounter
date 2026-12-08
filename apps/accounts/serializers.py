"""Serializers for account login, password change, and user profiles."""
from django.conf import settings
from rest_framework import serializers

from .crypto import decrypt_auth_payload
from .models import User


def _resolve_avatar_url(avatar_url: str, request) -> str:
    if not avatar_url:
        return ""
    if avatar_url.startswith("/") and request is not None:
        return request.build_absolute_uri(avatar_url)
    return avatar_url


class EncryptedPayloadSerializer(serializers.Serializer):
    v = serializers.IntegerField(required=False, default=1)
    epk = serializers.CharField(help_text="客户端临时 P-256 SPKI 公钥（Base64）")
    iv = serializers.CharField(help_text="12 字节 AES-GCM 随机 IV（Base64）")
    ct = serializers.CharField(help_text="AES-256-GCM 密文+AuthTag（Base64）")


class LoginSerializer(serializers.Serializer):
    username = serializers.CharField(
        max_length=150,
        required=False,
        allow_blank=True,
        help_text="登录账号（学生填学号，教师填管理员分配的账号或工号）",
    )
    password = serializers.CharField(
        max_length=128,
        write_only=True,
        required=False,
        allow_blank=True,
        trim_whitespace=False,
    )
    encrypted_payload = EncryptedPayloadSerializer(required=False, write_only=True)

    def validate(self, attrs):
        encrypted = attrs.get("encrypted_payload")
        if encrypted is not None:
            decrypted = decrypt_auth_payload(encrypted)
            username = str(decrypted.get("username") or attrs.get("username") or "").strip()
            password = decrypted.get("password")
            if not username:
                raise serializers.ValidationError({"username": "请输入账号。"})
            if not isinstance(password, str) or not password:
                raise serializers.ValidationError({"password": "请输入密码。"})
            attrs["username"] = username
            attrs["password"] = password
            return attrs

        if not getattr(settings, "AUTH_ALLOW_PLAINTEXT_PASSWORD", False):
            raise serializers.ValidationError(
                {"encrypted_payload": "禁止明文传输密码，请先获取公钥并加密提交。"}
            )

        username = str(attrs.get("username") or "").strip()
        password = attrs.get("password") or ""
        if not username:
            raise serializers.ValidationError({"username": "请输入账号。"})
        if not password:
            raise serializers.ValidationError({"password": "请输入密码。"})
        attrs["username"] = username
        attrs["password"] = password
        return attrs


class ChangePasswordSerializer(serializers.Serializer):
    old_password = serializers.CharField(
        max_length=128,
        write_only=True,
        required=False,
        allow_blank=True,
        trim_whitespace=False,
    )
    new_password = serializers.CharField(
        max_length=128,
        write_only=True,
        required=False,
        allow_blank=True,
        trim_whitespace=False,
    )
    confirm_password = serializers.CharField(
        max_length=128,
        write_only=True,
        required=False,
        allow_blank=True,
        trim_whitespace=False,
    )
    encrypted_payload = EncryptedPayloadSerializer(required=False, write_only=True)

    def validate(self, attrs):
        encrypted = attrs.get("encrypted_payload")
        if encrypted is not None:
            decrypted = decrypt_auth_payload(encrypted)
            old_password = decrypted.get("old_password")
            new_password = decrypted.get("new_password")
            confirm_password = decrypted.get("confirm_password")
            if not isinstance(old_password, str) or not old_password:
                raise serializers.ValidationError({"old_password": "请输入原密码。"})
            if not isinstance(new_password, str) or not new_password:
                raise serializers.ValidationError({"new_password": "请输入新密码。"})
            if confirm_password is not None and new_password != confirm_password:
                raise serializers.ValidationError({"confirm_password": "两次输入的新密码不一致。"})
            attrs["old_password"] = old_password
            attrs["new_password"] = new_password
            return attrs

        if not getattr(settings, "AUTH_ALLOW_PLAINTEXT_PASSWORD", False):
            raise serializers.ValidationError(
                {"encrypted_payload": "禁止明文传输密码，请使用加密提交。"}
            )

        old_password = attrs.get("old_password") or ""
        new_password = attrs.get("new_password") or ""
        confirm = attrs.get("confirm_password")
        if not old_password:
            raise serializers.ValidationError({"old_password": "请输入原密码。"})
        if not new_password:
            raise serializers.ValidationError({"new_password": "请输入新密码。"})
        if confirm is not None and new_password != confirm:
            raise serializers.ValidationError({"confirm_password": "两次输入的新密码不一致。"})
        attrs["old_password"] = old_password
        attrs["new_password"] = new_password
        return attrs


class UserBriefSerializer(serializers.ModelSerializer):
    display_name = serializers.CharField(read_only=True)
    social_name = serializers.CharField(read_only=True)
    avatar_url = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = [
            "id",
            "role",
            "real_name",
            "student_no",
            "nickname",
            "display_name",
            "social_name",
            "avatar_url",
        ]
        read_only_fields = fields

    def get_avatar_url(self, obj: User) -> str:
        return _resolve_avatar_url(obj.avatar_url, self.context.get("request"))


class UserProfileSerializer(serializers.ModelSerializer):
    display_name = serializers.CharField(read_only=True)
    social_name = serializers.CharField(read_only=True)
    profile_completed = serializers.BooleanField(read_only=True)
    joined_class_count = serializers.SerializerMethodField()
    managed_class_count = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = [
            "id",
            "username",
            "role",
            "real_name",
            "student_no",
            "nickname",
            "display_name",
            "social_name",
            "avatar_url",
            "must_change_password",
            "profile_completed",
            "joined_class_count",
            "managed_class_count",
            "created_at",
        ]
        read_only_fields = [
            "id",
            "username",
            "role",
            "student_no",
            "display_name",
            "social_name",
            "must_change_password",
            "profile_completed",
            "joined_class_count",
            "managed_class_count",
            "created_at",
        ]

    def to_representation(self, instance: User):
        data = super().to_representation(instance)
        data["avatar_url"] = _resolve_avatar_url(instance.avatar_url, self.context.get("request"))
        return data

    def get_joined_class_count(self, obj: User) -> int:
        if hasattr(obj, "class_memberships"):
            return obj.class_memberships.filter(status="active").count()
        return 0

    def get_managed_class_count(self, obj: User) -> int:
        if obj.is_teacher and hasattr(obj, "teaching_classes"):
            return obj.teaching_classes.filter(is_active=True).count()
        return 0

    def validate_real_name(self, value: str) -> str:
        return value.strip()

    def validate_nickname(self, value: str) -> str:
        return value.strip()

    def validate_avatar_url(self, value: str) -> str:
        cleaned = (value or "").strip()
        if not cleaned:
            return ""
        if not (
            cleaned.startswith("https://")
            or cleaned.startswith("http://")
            or cleaned.startswith("/media/")
        ):
            raise serializers.ValidationError("头像地址格式无效。")
        return cleaned
