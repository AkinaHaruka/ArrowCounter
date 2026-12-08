"""Serializers for account login, password change, and user profiles."""
from rest_framework import serializers

from .models import User


def _resolve_avatar_url(avatar_url: str, request) -> str:
    if not avatar_url:
        return ""
    if avatar_url.startswith("/") and request is not None:
        return request.build_absolute_uri(avatar_url)
    return avatar_url


class LoginSerializer(serializers.Serializer):
    username = serializers.CharField(
        max_length=150,
        help_text="登录账号（学生填学号，教师填管理员分配的账号或工号）",
    )
    password = serializers.CharField(
        max_length=128,
        write_only=True,
        trim_whitespace=False,
    )


class ChangePasswordSerializer(serializers.Serializer):
    old_password = serializers.CharField(
        max_length=128,
        write_only=True,
        trim_whitespace=False,
    )
    new_password = serializers.CharField(
        max_length=128,
        write_only=True,
        trim_whitespace=False,
    )
    confirm_password = serializers.CharField(
        max_length=128,
        write_only=True,
        required=False,
        trim_whitespace=False,
    )

    def validate(self, attrs):
        confirm = attrs.get("confirm_password")
        if confirm is not None and attrs["new_password"] != confirm:
            raise serializers.ValidationError({"confirm_password": "两次输入的新密码不一致。"})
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
