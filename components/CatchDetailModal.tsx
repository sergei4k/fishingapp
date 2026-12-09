import { useAuth, useRequireAuth } from "@/lib/auth";
import { formatCatchDate } from "@/lib/dateFormat";
import { theme } from '../lib/theme';
import { filterGearOptions, getGearLabel, getGearPickerTab, GEAR_CATEGORY_COLOR, GEAR_CATEGORY_ICON, type GearPickerTab } from "@/lib/gear";
import { getTackleKindLabel } from "@/lib/tackle";
import gearPhotos from "@/lib/gearPhotos";
import { useLanguage } from "@/lib/language";
import { isProfane } from "@/lib/profanity";
import { pb } from "@/lib/pocketbase";
import { getSpeciesHabitat, getSpeciesLabel, getSpeciesOptions, type SpeciesHabitat } from "@/lib/species";
import speciesPhotos from "@/lib/speciesPhotos";
import { Ionicons } from "@expo/vector-icons";
import MapboxGL from "@rnmapbox/maps";
import FishLoader from "@/components/FishLoader";
import { VerifiedBadge } from "@/components/VerifiedBadge";
import { useMapboxReady } from "@/lib/mapbox";
import { Image as ExpoImage } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import { useRouter } from "expo-router";
import React, { useEffect, useRef, useState } from "react";
import { Animated, ActivityIndicator, Alert, Dimensions, FlatList, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, Share, StyleSheet, Switch, TouchableOpacity, View } from "react-native";
import { Text, TextInput } from "@/components/AppText";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";

const SCREEN_WIDTH = Dimensions.get("window").width;

function CatchPhoto({ uri, onLoadingChange, onAspectRatioChange }: {
  uri: string;
  onLoadingChange?: (loading: boolean) => void;
  onAspectRatioChange?: (aspectRatio: number) => void;
}) {
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
  }, [uri]);

  return (
    <View style={styles.catchPhoto}>
      <ExpoImage
        source={{ uri }}
        placeholder={require("../assets/placeholder.png")}
        cachePolicy="memory-disk"
        transition={120}
        contentFit="contain"
        style={styles.catchPhotoImage}
        onLoad={(event) => {
          const { width, height } = event.source;
          if (width > 0 && height > 0) onAspectRatioChange?.(width / height);
        }}
        onLoadEnd={() => {
          setLoading(false);
          onLoadingChange?.(false);
        }}
        onError={() => {
          setLoading(false);
          onLoadingChange?.(false);
        }}
      />
      {loading && (
        <View style={styles.catchPhotoLoader} pointerEvents="none">
          <FishLoader size={76} />
        </View>
      )}
    </View>
  );
}

export type CatchDetail = {
  id: string;
  imageUrl?: string | null;
  extraPhotos?: string[];
  photoCatches?: Array<{ species?: string | null; gear?: string | null; length?: string; weight?: string }> | string;
  species?: string;
  description?: string;
  length?: string;
  weight?: string;
  date?: string;
  gear?: string;
  userId?: string;
  username?: string;
  name?: string;
  avatarUrl?: string;
  verified?: boolean;
  lat?: number | null;
  lon?: number | null;
  waterBodyId?: string;
  waterBodyName?: string;
  /** Rod and reel names stored on the catch. */
  rod?: string | null;
  reel?: string | null;
  isPublic?: boolean;
};

export type EditableFields = {
  species?: string | null;
  gear?: string | null;
  description?: string;
  length?: string;
  weight?: string;
  extraPhotos?: string[];
  existingExtraPhotos?: string[];
  removePrimaryPhoto?: boolean;
  photoCatches?: Array<{ species?: string | null; gear?: string | null; length?: string; weight?: string }>;
  location?: { lat: number; lon: number } | null;
  isPublic?: boolean;
};

type Props = {
  catch: CatchDetail | null;
  onClose: () => void;
  onShowOnMap?: () => void;
  onLikeChange?: (catchId: string, delta: number, isLiked: boolean, likeId: string | null) => void;
  onCommentAdded?: (catchId: string) => void;
  onCommentCountSynced?: (catchId: string, count: number) => void;
  // Owner-only (show edit/delete UI when provided)
  onSave?: (catchId: string, fields: EditableFields) => Promise<void>;
  onDelete?: (catchId: string) => void;
  onUserPress?: (userId: string) => void;
  onReportCatch?: (catchId: string, userId?: string | null) => void;
  onReportComment?: (commentId: string, userId?: string | null, catchId?: string | null) => void;
  onBlockUser?: (userId: string) => void;
  blockedUserIds?: string[];
};

export default function CatchDetailModal({
  catch: item,
  onClose,
  onShowOnMap,
  onLikeChange,
  onCommentAdded,
  onCommentCountSynced,
  onSave,
  onDelete,
  onUserPress,
  onReportCatch,
  onReportComment,
  onBlockUser,
  blockedUserIds = [],
}: Props) {
  const { user } = useAuth();
  const requireAuth = useRequireAuth();
  const { language, t } = useLanguage();
  const router = useRouter();
  const mapboxReady = useMapboxReady();
  const insets = useSafeAreaInsets();
  const safeTop = insets.top;
  const safeBottom = insets.bottom;

  const [photoIndex, setPhotoIndex] = useState(0);
  const photoCarouselRef = useRef<ScrollView>(null);
  const [photoLoading, setPhotoLoading] = useState(true);
  const [loadedPhotos, setLoadedPhotos] = useState<Record<number, boolean>>({});
  const [photoAspectRatios, setPhotoAspectRatios] = useState<Record<number, number>>({});
  const [fullscreenPhoto, setFullscreenPhoto] = useState<string | null>(null);

  const [likeCount, setLikeCount] = useState(0);
  const [isLiked, setIsLiked] = useState(false);
  const [likeId, setLikeId] = useState<string | null>(null);
  const pendingOps = useRef<Record<string, number>>({});
  const pendingCommentLikeOps = useRef<Record<string, number>>({});
  const likeScale = useRef(new Animated.Value(1)).current;
  const photoLikeScale = useRef(new Animated.Value(0.4)).current;
  const photoLikeOpacity = useRef(new Animated.Value(0)).current;
  const photoTapTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [comments, setComments] = useState<any[]>([]);
  const [newComment, setNewComment] = useState("");
  const [replyToComment, setReplyToComment] = useState<any | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [showComments, setShowComments] = useState(false);
  const [commentsInitialized, setCommentsInitialized] = useState(false);

  const [editing, setEditing] = useState(false);
  const [editDescription, setEditDescription] = useState("");
  const [editLength, setEditLength] = useState("");
  const [editWeight, setEditWeight] = useState("");
  const [editSpecies, setEditSpecies] = useState<string | null>(null);
  const [editGear, setEditGear] = useState<string | null>(null);
  const [editPhotoCatches, setEditPhotoCatches] = useState<Array<{ species?: string | null; gear?: string | null; length?: string; weight?: string }>>([]);
  const [editPrimaryPhotoRemoved, setEditPrimaryPhotoRemoved] = useState(false);
  const [editExistingExtraPhotos, setEditExistingExtraPhotos] = useState<string[]>([]);
  const [editExtraPhotos, setEditExtraPhotos] = useState<string[]>([]);
  const [editLocation, setEditLocation] = useState<{ lat: number; lon: number } | null>(null);
  const [editLocationPickerVisible, setEditLocationPickerVisible] = useState(false);
  const [editIsPublic, setEditIsPublic] = useState(true);
  const [editLocationCenter, setEditLocationCenter] = useState<[number, number]>([37.618423, 55.751244]);
  const [editSpeciesModal, setEditSpeciesModal] = useState(false);
  const [editSpeciesTab, setEditSpeciesTab] = useState<SpeciesHabitat>("freshwater");
  const [editGearModal, setEditGearModal] = useState(false);
  const [editGearTab, setEditGearTab] = useState<GearPickerTab>("lure");
  const [editSpeciesSearch, setEditSpeciesSearch] = useState("");
  const [editGearSearch, setEditGearSearch] = useState("");
  const [showMenu, setShowMenu] = useState(false);
  const [saving, setSaving] = useState(false);
  const currentCatchId = item?.id ?? null;
  let photoCatches: Array<{ species?: string | null; gear?: string | null; length?: string; weight?: string }> = [];
  if (Array.isArray(item?.photoCatches)) photoCatches = item.photoCatches;
  else if (typeof item?.photoCatches === "string") {
    try {
      const parsed = JSON.parse(item.photoCatches);
      if (Array.isArray(parsed)) photoCatches = parsed;
    } catch {}
  }
  const activePhotoCatch = photoCatches[photoIndex];
  const displayedSpecies = activePhotoCatch?.species ?? item?.species;
  const displayedGear = activePhotoCatch?.gear ?? item?.gear;
  const displayedLength = activePhotoCatch?.length ?? item?.length;
  const displayedWeight = activePhotoCatch?.weight ?? item?.weight;
  const displayedTackle = (["rod", "reel"] as const)
    .map((kind) => ({ kind, name: (kind === "rod" ? item?.rod : item?.reel) ?? "" }))
    .filter((entry) => entry.name !== "");
  const commentCountSyncRef = useRef(onCommentCountSynced);

  const selectPhotoIndex = (nextIndex: number) => {
    if (editing) {
      setEditPhotoCatches((current) => {
        const next = [...current];
        next[photoIndex] = { species: editSpecies, gear: editGear, length: editLength, weight: editWeight };
        const details = next[nextIndex] ?? {};
        setEditSpecies(details.species ?? null);
        setEditGear(details.gear ?? null);
        setEditLength(details.length ?? "");
        setEditWeight(details.weight ?? "");
        return next;
      });
    }
    setPhotoIndex(nextIndex);
  };

  const upsertComment = (list: any[], nextComment: any) => {
    if (!nextComment?.id) return list;
    const existingIndex = list.findIndex((comment) => comment.id === nextComment.id);
    if (existingIndex === -1) return [...list, nextComment];
    return list.map((comment, index) => (index === existingIndex ? nextComment : comment));
  };

  const avatarUrlFromUser = (u: any): string | null =>
    u?.avatar ? `${pb.baseURL}/api/files/_pb_users_auth_/${u.id}/${u.avatar}?thumb=100x100` : null;

  const formatCommentDate = (value: unknown) => {
    if (!value) return "";
    const date = new Date(typeof value === "number" ? value : String(value));
    if (Number.isNaN(date.getTime())) return "";
    const elapsedSeconds = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
    if (elapsedSeconds < 60) return language === "ru" ? "сейчас" : "now";
    const minutes = Math.floor(elapsedSeconds / 60);
    if (minutes < 60) return language === "ru" ? `${minutes} мин` : `${minutes}m`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return language === "ru" ? `${hours} ч` : `${hours}h`;
    const days = Math.floor(hours / 24);
    return language === "ru" ? `${days} дн` : `${days}d`;
  };

  useEffect(() => {
    commentCountSyncRef.current = onCommentCountSynced;
  }, [onCommentCountSynced]);

  useEffect(() => () => {
    if (photoTapTimeout.current) clearTimeout(photoTapTimeout.current);
  }, []);

  useEffect(() => {
    if (!currentCatchId || !commentsInitialized) return;
    commentCountSyncRef.current?.(currentCatchId, comments.length);
  }, [comments.length, commentsInitialized, currentCatchId]);

  useEffect(() => {
    if (!currentCatchId) return;
    const catchId = currentCatchId;

    setPhotoIndex(0);
    setPhotoLoading(true);
    setLoadedPhotos({});
    setPhotoAspectRatios({});
    setFullscreenPhoto(null);
    setLikeCount(0);
    setIsLiked(false);
    setLikeId(null);
    setComments([]);
    setNewComment("");
    setReplyToComment(null);
    setShowComments(false);
    setCommentsInitialized(false);
    setEditing(false);
    setShowMenu(false);
    setEditSpeciesSearch("");
    setEditGearSearch("");

    (async () => {
      try {
        const [likesResult, commentsResult] = await Promise.all([
          pb.collection("likes").getFullList({ filter: `catch_id = "${catchId}"`, requestKey: null }),
          pb.collection("comments").getFullList({ filter: `catch_id = "${catchId}"`, sort: "created", requestKey: null }),
        ]);
        setLikeCount(likesResult.length);
        const myLike = likesResult.find((l: any) => l.user_id === user?.id);
        setIsLiked(!!myLike);
        setLikeId(myLike?.id ?? null);

        // Fetch commenters' avatars explicitly (works whether user_id is a relation or text)
        const commenterIds = [...new Set(commentsResult.map((c: any) => c.user_id).filter(Boolean))] as string[];
        const userMap: Record<string, any> = {};
        if (commenterIds.length > 0) {
          const users = await pb.collection("users").getFullList({
            filter: commenterIds.map((id) => `id = "${id}"`).join(" || "),
            fields: "id,avatar",
            requestKey: null,
          }).catch(() => [] as any[]);
          for (const u of users) userMap[u.id] = u;
        }
        const commentIds = commentsResult.map((c: any) => c.id);
        const commentLikes = commentIds.length
          ? await pb.collection("comment_likes").getFullList({ filter: commentIds.map((id) => `comment_id = "${id}"`).join(" || "), requestKey: null }).catch(() => [] as any[])
          : [];
        const commentLikeStats = new Map<string, { count: number; mine: any | null }>();
        for (const like of commentLikes as any[]) {
          const stats = commentLikeStats.get(like.comment_id) ?? { count: 0, mine: null };
          stats.count += 1;
          if (like.user_id === user?.id) stats.mine = like;
          commentLikeStats.set(like.comment_id, stats);
        }
        setComments(commentsResult.map((c: any) => {
          const stats = commentLikeStats.get(c.id) ?? { count: 0, mine: null };
          return { ...c, _avatarUrl: avatarUrlFromUser(userMap[c.user_id]), _likeCount: stats.count, _likeId: stats.mine?.id ?? null };
        }));
        setCommentsInitialized(true);
      } catch {}
    })();

    let unsubComments: (() => void) | null = null;
    pb.collection("comments").subscribe("*", (e) => {
      if (e.record?.catch_id !== catchId) return;
      if (e.action === "create") {
        setComments((prev) => upsertComment(prev, e.record));
        setCommentsInitialized(true);
        // Backfill the commenter's avatar (realtime events have no expand)
        (async () => {
          let avatarUrl: string | null = null;
          try {
            if (e.record.user_id === user?.id) {
              avatarUrl = avatarUrlFromUser(user);
            } else {
              const u = await pb.collection("users").getOne(e.record.user_id, { fields: "id,avatar", requestKey: null });
              avatarUrl = avatarUrlFromUser(u);
            }
          } catch {}
          setComments((prev) => prev.map((c) => (c.id === e.record.id ? { ...c, _avatarUrl: avatarUrl } : c)));
        })();
      } else if (e.action === "delete") {
        setComments((prev) => prev.filter((c) => c.id !== e.record.id));
        setCommentsInitialized(true);
      }
    }, { requestKey: null } as any)
      .then((fn: () => void) => { unsubComments = fn; })
      .catch(() => {});

    let unsub: (() => void) | null = null;
    pb.collection("likes").subscribe("*", (e) => {
      if (e.record?.catch_id !== catchId) return;
      const isOwn = e.record.user_id === user?.id;
      if (isOwn) {
        const key = `${catchId}:${e.action}`;
        if (pendingOps.current[key] && Date.now() - pendingOps.current[key] < 5000) {
          delete pendingOps.current[key];
          return;
        }
      }
      if (e.action === "create") {
        setLikeCount((c) => c + 1);
        if (isOwn) { setIsLiked(true); setLikeId(e.record.id); }
      } else if (e.action === "delete") {
        setLikeCount((c) => Math.max(0, c - 1));
        if (isOwn) { setIsLiked(false); setLikeId(null); }
      }
    }, { requestKey: null } as any)
      .then((fn: () => void) => { unsub = fn; })
      .catch(() => {});

    let unsubCommentLikes: (() => void) | null = null;
    pb.collection("comment_likes").subscribe("*", (e) => {
      const commentId = e.record?.comment_id;
      if (!commentId) return;
      const isOwn = e.record.user_id === user?.id;
      if (isOwn) {
        const key = `${commentId}:${e.action}`;
        if (pendingCommentLikeOps.current[key] && Date.now() - pendingCommentLikeOps.current[key] < 5000) {
          delete pendingCommentLikeOps.current[key];
          return;
        }
      }
      setComments((prev) => prev.map((comment) => {
        if (comment.id !== commentId) return comment;
        if (e.action === "create") {
          return {
            ...comment,
            _likeCount: (comment._likeCount ?? 0) + 1,
            _likeId: isOwn ? e.record.id : comment._likeId,
          };
        }
        if (e.action === "delete") {
          return {
            ...comment,
            _likeCount: Math.max(0, (comment._likeCount ?? 0) - 1),
            _likeId: isOwn ? null : comment._likeId,
          };
        }
        return comment;
      }));
    }, { requestKey: null } as any)
      .then((fn: () => void) => { unsubCommentLikes = fn; })
      .catch(() => {});

    return () => { unsub?.(); unsubComments?.(); unsubCommentLikes?.(); };
  }, [currentCatchId, user?.id]);

  const animateLike = () => {
    Animated.sequence([
      Animated.spring(likeScale, { toValue: 1.4, useNativeDriver: true, speed: 40, bounciness: 12 }),
      Animated.spring(likeScale, { toValue: 1, useNativeDriver: true, speed: 20, bounciness: 6 }),
    ]).start();
  };

  const animatePhotoLike = () => {
    photoLikeScale.setValue(0.4);
    photoLikeOpacity.setValue(0);
    Animated.parallel([
      Animated.sequence([
        Animated.spring(photoLikeScale, { toValue: 1.2, useNativeDriver: true, speed: 35, bounciness: 10 }),
        Animated.spring(photoLikeScale, { toValue: 1, useNativeDriver: true, speed: 20, bounciness: 6 }),
      ]),
      Animated.sequence([
        Animated.timing(photoLikeOpacity, { toValue: 1, duration: 100, useNativeDriver: true }),
        Animated.delay(450),
        Animated.timing(photoLikeOpacity, { toValue: 0, duration: 250, useNativeDriver: true }),
      ]),
    ]).start();
  };

  const createLike = async () => {
    if (!item || !user || isLiked) return;

    const catchId = item.id;
    pendingOps.current[`${catchId}:create`] = Date.now();
    setIsLiked(true);
    setLikeCount((c) => c + 1);
    onLikeChange?.(catchId, 1, true, null);
    try {
      const record = await pb.collection("likes").create({ catch_id: catchId, user_id: user.id });
      setLikeId(record.id);
      onLikeChange?.(catchId, 0, true, record.id);
    } catch {
      delete pendingOps.current[`${catchId}:create`];
      setIsLiked(false);
      setLikeCount((c) => Math.max(0, c - 1));
      onLikeChange?.(catchId, -1, false, null);
    }
  };

  const toggleLike = async () => {
    if (!requireAuth()) return;
    if (!item || !user) return;
    animateLike();
    const catchId = item.id;
    if (isLiked && likeId) {
      const prevId = likeId;
      pendingOps.current[`${catchId}:delete`] = Date.now();
      setIsLiked(false);
      setLikeCount((c) => c - 1);
      setLikeId(null);
      onLikeChange?.(catchId, -1, false, null);
      try {
        await pb.collection("likes").delete(prevId);
      } catch {
        delete pendingOps.current[`${catchId}:delete`];
        setIsLiked(true);
        setLikeCount((c) => c + 1);
        setLikeId(prevId);
        onLikeChange?.(catchId, 1, true, prevId);
      }
    } else await createLike();
  };

  const handlePhotoTap = (uri: string) => {
    if (photoTapTimeout.current) {
      clearTimeout(photoTapTimeout.current);
      photoTapTimeout.current = null;
      if (isLiked) animatePhotoLike(); else if (requireAuth()) {
        animatePhotoLike();
        void createLike();
      }
      return;
    }

    photoTapTimeout.current = setTimeout(() => {
      photoTapTimeout.current = null;
      setFullscreenPhoto(uri);
    }, 250);
  };

  const deleteComment = async (commentId: string) => {
    try {
      await pb.collection("comments").delete(commentId);
      setComments((prev) => prev.filter((c) => c.id !== commentId));
      setCommentsInitialized(true);
    } catch {}
  };

  const toggleCommentLike = async (comment: any) => {
    if (!requireAuth() || !user) return;
    if (comment._likeId === "pending") return;
    const action = comment._likeId ? "delete" : "create";
    const updateComment = (countDelta: number, likeId: string | null) => {
      setComments((prev) => prev.map((current) => current.id === comment.id ? {
        ...current,
        _likeCount: Math.max(0, (current._likeCount ?? 0) + countDelta),
        _likeId: likeId,
      } : current));
    };

    pendingCommentLikeOps.current[`${comment.id}:${action}`] = Date.now();
    if (action === "delete") {
      updateComment(-1, null);
      try {
        await pb.collection("comment_likes").delete(comment._likeId);
      } catch {
        delete pendingCommentLikeOps.current[`${comment.id}:delete`];
        updateComment(1, comment._likeId);
      }
      return;
    }

    updateComment(1, "pending");
    try {
      const record = await pb.collection("comment_likes").create({ comment_id: comment.id, user_id: user.id });
      setComments((prev) => prev.map((current) => current.id === comment.id ? { ...current, _likeId: record.id } : current));
    } catch {
      delete pendingCommentLikeOps.current[`${comment.id}:create`];
      updateComment(-1, null);
    }
  };

  const renderComment = (comment: any, index: number, isReply = false) => {
    const isOwn = comment.user_id === user?.id;
    return (
      <View key={comment.id || index} style={[styles.commentRow, isOwn && styles.commentRowOwn, isReply && styles.replyRow]}>
        {!isOwn && (
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={`Open ${comment.username || "user"}'s profile`}
            activeOpacity={onUserPress ? 0.7 : 1}
            disabled={!onUserPress}
            onPress={() => onUserPress?.(comment.user_id)}
            style={styles.commentAvatar}
          >
            {comment._avatarUrl ? <ExpoImage source={{ uri: comment._avatarUrl }} contentFit="cover" style={styles.commentAvatarImg} /> : <Ionicons name="person" size={15} color="#94a3b8" />}
          </TouchableOpacity>
        )}
        <Pressable
          style={[styles.commentBubble, isOwn ? styles.commentBubbleOwn : styles.commentBubbleOther]}
          onLongPress={!isOwn && onReportComment ? () => onReportComment(comment.id, comment.user_id, item?.id ?? null) : undefined}
          delayLongPress={500}
        >
          <View style={styles.commentHeader}>
            {!isOwn && <Text style={styles.commentUsername}>{comment.username}</Text>}
            {!!formatCommentDate(comment.created ?? comment.created_at) && <Text style={styles.commentDate}>{formatCommentDate(comment.created ?? comment.created_at)}</Text>}
          </View>
          <Text style={styles.commentText}>{comment.text}</Text>
          <View style={styles.commentMeta}>
            <TouchableOpacity onPress={() => toggleCommentLike(comment)} hitSlop={8} style={styles.commentLikeBtn}>
              <Ionicons name={comment._likeId ? "heart" : "heart-outline"} size={14} color={comment._likeId ? "#ffffff" : "#94a3b8"} />
              {comment._likeCount > 0 ? <Text style={[styles.commentLikeCount, comment._likeId && styles.commentLikeCountActive]}>{comment._likeCount}</Text> : null}
            </TouchableOpacity>
            {!isReply && <TouchableOpacity onPress={() => setReplyToComment(comment)} hitSlop={8} style={styles.replyBtn}><Text style={styles.replyBtnText}>{language === "ru" ? "Ответить" : "Reply"}</Text></TouchableOpacity>}
            {isOwn && <TouchableOpacity onPress={() => deleteComment(comment.id)} hitSlop={8} style={{ marginLeft: 8 }}><Ionicons name="trash" size={15} color="#f87171" /></TouchableOpacity>}
          </View>
        </Pressable>
      </View>
    );
  };

  const submitComment = async () => {
    if (submitting) return;
    if (!user) { requireAuth(); return; }
    if (!newComment.trim() || !item) return;
    if (isProfane(newComment.trim())) {
      Alert.alert(
        t("error"),
        language === "ru" ? "Комментарий содержит недопустимый текст." : "The comment contains objectionable text."
      );
      return;
    }
    setSubmitting(true);
    try {
      if (pb.authStore.record?.id !== user.id) {
        console.warn("[comments] auth user mismatch", {
          contextUserId: user.id,
          authStoreUserId: pb.authStore.record?.id ?? null,
        });
        pb.authStore.clear();
        router.push("/(auth)/login" as any);
        return;
      }

      if (!pb.authStore.isValid) {
        try {
          await pb.collection("users").authRefresh({ requestKey: null });
        } catch (authError: any) {
          console.warn("[comments] auth refresh failed", authError?.status, authError?.message, JSON.stringify(authError?.response));
          pb.authStore.clear();
          router.push("/(auth)/login" as any);
          return;
        }
      }

      const text = newComment.trim();
      const record = await pb.collection("comments").create({
        catch_id: item.id,
        user_id: user.id,
        username: user.username || user.name || "",
        text,
        parent_id: replyToComment?.id ?? "",
      }, { requestKey: null });
      setComments((prev) => upsertComment(prev, { ...record, _avatarUrl: avatarUrlFromUser(user) }));
      setCommentsInitialized(true);
      setNewComment("");
      setReplyToComment(null);
      onCommentAdded?.(item.id);
      // Push is sent server-side (pb_hooks) in the recipient's saved language.
    } catch (error: any) {
      console.warn("[comments] create failed", error?.status, error?.message, JSON.stringify(error?.response));
      Alert.alert(t("error"), t("saveError"));
    } finally { setSubmitting(false); }
  };

  const handleShare = async () => {
    if (!item) return;
    const species = getSpeciesLabel(item.species, language);
    const parts = [
      species,
      item.weight ? `${item.weight} kg` : null,
      item.length ? `${item.length} cm` : null,
    ].filter(Boolean).join(" • ");
    const message = language === "ru"
      ? `🎣 ${parts}\n\nПоймано в StrikeFeed — приложение для рыбаков\nhttps://play.google.com/store/apps/details?id=com.strikefeed.myapp`
      : `🎣 ${parts}\n\nCaught with StrikeFeed — the fishing app\nhttps://play.google.com/store/apps/details?id=com.strikefeed.myapp`;
    try {
      await Share.share({ message });
    } catch (e) {
      console.warn("share error:", e);
    }
  };

  const startEdit = () => {
    if (!item) return;
    setEditDescription(item.description || "");
    setEditLength(item.length || "");
    setEditWeight(item.weight || "");
    setEditSpecies(item.species ?? null);
    setEditSpeciesTab(getSpeciesHabitat(item.species));
    setEditGear(item.gear ?? null);
    setEditPhotoCatches(photoCatches.length ? photoCatches : [{ species: item.species, gear: item.gear, length: item.length, weight: item.weight }]);
    setEditPrimaryPhotoRemoved(false);
    setEditExistingExtraPhotos(item.extraPhotos ?? []);
    setEditExtraPhotos([]);
    const lat = Number(item.lat);
    const lon = Number(item.lon);
    const location = Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon } : null;
    setEditLocation(location);
    setEditLocationCenter(location ? [location.lon, location.lat] : [37.618423, 55.751244]);
    setEditIsPublic(item.isPublic !== false);
    setShowMenu(false);
    setEditing(true);
  };

  const pickExtraPhoto = async () => {
    if (editExistingExtraPhotos.length + editExtraPhotos.length >= 5) return;
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsEditing: true,
        aspect: [4, 3],
        quality: 1,
      });
      const asset = result.assets?.[0];
      if (result.canceled || !asset) return;
      setEditExtraPhotos((current) => editExistingExtraPhotos.length + current.length < 5 ? [...current, asset.uri] : current);
    } catch {
      Alert.alert(t("error"), language === "ru" ? "Не удалось выбрать фото." : "Could not select the photo.");
    }
  };

  const handleSave = async () => {
    if (!item || !onSave) return;
    if (editDescription.trim() && isProfane(editDescription)) {
      Alert.alert(
        t("error"),
        language === "ru" ? "Описание содержит недопустимый текст." : "The description contains objectionable text."
      );
      return;
    }
    setSaving(true);
    try {
      await onSave(item.id, {
        species: editSpecies,
        gear: editGear,
        description: editDescription,
        length: editLength,
        weight: editWeight,
        extraPhotos: editExtraPhotos,
        existingExtraPhotos: editExistingExtraPhotos,
        removePrimaryPhoto: editPrimaryPhotoRemoved,
        photoCatches: editPhotoCatches.map((details, index) => index === photoIndex ? { species: editSpecies, gear: editGear, length: editLength, weight: editWeight } : details),
        location: editLocation,
        isPublic: editIsPublic,
      });
      setEditing(false);
    } catch {
      Alert.alert(t("error"), t("saveError"));
    } finally {
      setSaving(false);
    }
  };

  const photos = [
    ...(item?.imageUrl ? [item.imageUrl] : []),
    ...(item?.extraPhotos || []),
  ];

  const formatDate = (val?: string) => {
    return formatCatchDate(val, language) || t("recently");
  };

  const canEdit = !!onSave || !!onDelete;
  const isOwner = canEdit || (!!item?.userId && item.userId === user?.id);
  const canModerate = !!item?.userId && !isOwner && (!!onReportCatch || !!onBlockUser);
  const canShowMenu = canEdit || canModerate;

  return (
    <>
      <Modal visible={!!item} animationType="slide" onRequestClose={onClose}>
        <KeyboardAvoidingView
          style={[styles.screen, { paddingTop: safeTop }]}
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          keyboardVerticalOffset={0}
        >
          {/* Header */}
          <View style={styles.header}>
            <TouchableOpacity style={styles.closeBtn} onPress={onClose} hitSlop={8}>
              <Ionicons name="arrow-back" size={20} color="#e6eef8" />
            </TouchableOpacity>
            {canShowMenu ? (
              <View>
                <TouchableOpacity style={styles.closeBtn} onPress={() => setShowMenu((v) => !v)} hitSlop={8}>
                  <Ionicons name="ellipsis-vertical" size={20} color="#e6eef8" />
                </TouchableOpacity>
                {showMenu && (
                  <View style={styles.dropdownMenu}>
                    {onSave && isOwner && (
                      <TouchableOpacity style={styles.dropdownItem} onPress={startEdit}>
                        <Ionicons name="pencil-outline" size={15} color="#cbd5e1" style={{ marginRight: 10 }} />
                        <Text style={styles.dropdownItemText}>{t("edit")}</Text>
                      </TouchableOpacity>
                    )}
                    {onDelete && isOwner && (
                      <TouchableOpacity
                        style={styles.dropdownItem}
                        onPress={() => { setShowMenu(false); item && onDelete(item.id); }}
                      >
                        <Ionicons name="trash-outline" size={15} color="#f87171" style={{ marginRight: 10 }} />
                        <Text style={[styles.dropdownItemText, { color: "#f87171" }]}>{t("delete")}</Text>
                      </TouchableOpacity>
                    )}
                    {canEdit && canModerate && <View style={styles.dropdownDivider} />}
                    {onReportCatch && item && !isOwner && (
                      <TouchableOpacity
                        style={styles.dropdownItem}
                        onPress={() => { setShowMenu(false); onReportCatch(item.id, item.userId); }}
                      >
                        <Ionicons name="flag-outline" size={15} color="#fbbf24" style={{ marginRight: 15 }} />
                        <Text style={styles.dropdownItemText}>{t("reportContent")}</Text>
                      </TouchableOpacity>
                    )}
                    {onBlockUser && item?.userId && !isOwner && (
                      <TouchableOpacity
                        style={styles.dropdownItem}
                        onPress={() => { setShowMenu(false); onBlockUser(item.userId!); }}
                      >
                        <Ionicons name="ban-outline" size={15} color="#f87171" style={{ marginRight: 15 }} />
                        <Text style={[styles.dropdownItemText, { color: "#ffffff" }]}>{t("blockUser")}</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                )}
              </View>
            ) : (
              <View style={{ width: 28 }} />
            )}
          </View>

          <ScrollView
            contentContainerStyle={[styles.content, { paddingBottom: safeBottom + 40 }]}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="interactive"
          >
            {/* User row */}
            {(item?.username || item?.name || item?.avatarUrl) && (
              <Pressable
                style={styles.userRow}
                onPress={() => item.userId && onUserPress && onUserPress(item.userId)}
              >
                <View style={styles.avatar}>
                  {item.avatarUrl ? (
                    <ExpoImage source={{ uri: item.avatarUrl }} contentFit="cover" style={styles.avatarImg} />
                  ) : (
                    <Ionicons name="person" size={20} color="#94a3b8" />
                  )}
                </View>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                  <Text style={styles.userName}>{item.username || item.name}</Text>
                  {item.verified ? <VerifiedBadge size={12} /> : null}
                </View>
                <Text style={styles.userDate}>{formatDate(item.date)}</Text>
              </Pressable>
            )}

            {/* Photo carousel */}
            {photos.length > 0 && (
              <View style={styles.photoCarousel}>
                <ScrollView
                  ref={photoCarouselRef}
                  horizontal
                  pagingEnabled
                  showsHorizontalScrollIndicator={false}
                  scrollEventThrottle={16}
                  style={{ width: SCREEN_WIDTH }}
                  onMomentumScrollEnd={(e) => {
                    const nextIndex = Math.round(e.nativeEvent.contentOffset.x / SCREEN_WIDTH);
                    setPhotoLoading(!loadedPhotos[nextIndex]);
                    selectPhotoIndex(nextIndex);
                  }}
                    >
                      {photos.map((uri, i) => (
                        <View
                          key={i}
                          style={[
                            styles.catchPhotoPage,
                            { height: photoAspectRatios[i] ? SCREEN_WIDTH / photoAspectRatios[i] : 280 },
                          ]}
                        >
                        <Pressable onPress={() => handlePhotoTap(uri)} style={styles.catchPhotoPressable}>
                          <CatchPhoto
                            uri={uri}
                            onAspectRatioChange={(aspectRatio) => {
                              setPhotoAspectRatios((current) => ({ ...current, [i]: aspectRatio }));
                            }}
                          onLoadingChange={(loading) => {
                            setLoadedPhotos((current) => ({ ...current, [i]: !loading }));
                              if (i === photoIndex) setPhotoLoading(loading);
                            }}
                          />
                        </Pressable>
                        <Animated.View pointerEvents="none" style={[styles.photoLikeOverlay, { opacity: photoLikeOpacity, transform: [{ scale: photoLikeScale }] }]}>
                          <Ionicons name="heart" size={88} color="#ffffff" />
                        </Animated.View>
                    </View>
                  ))}
                </ScrollView>
                {photoIndex > 0 && <TouchableOpacity style={[styles.photoCarouselArrow, styles.photoCarouselArrowLeft]} onPress={() => photoCarouselRef.current?.scrollTo({ x: (photoIndex - 1) * SCREEN_WIDTH, animated: true })} accessibilityLabel={language === "ru" ? "Предыдущее фото" : "Previous photo"}>
                  <Ionicons name="chevron-back" size={16} color="#ffffff" />
                </TouchableOpacity>}
                {photoIndex < photos.length - 1 && <TouchableOpacity style={[styles.photoCarouselArrow, styles.photoCarouselArrowRight]} onPress={() => photoCarouselRef.current?.scrollTo({ x: (photoIndex + 1) * SCREEN_WIDTH, animated: true })} accessibilityLabel={language === "ru" ? "Следующее фото" : "Next photo"}>
                  <Ionicons name="chevron-forward" size={16} color="#ffffff" />
                </TouchableOpacity>}
                {photos.length > 1 && (
                  <View style={styles.dotRow}>
                    {photos.map((_, i) => (
                      <View key={i} style={[styles.dot, i === photoIndex && styles.dotActive]} />
                    ))}
                  </View>
                )}
                {photoLoading && (
                  <View style={styles.photoLoadingOverlay} pointerEvents="none">
                    <FishLoader size={76} />
                  </View>
                )}
              </View>
            )}

            {/* Like / comment row */}
            <View style={styles.likeCommentRow}>
              <TouchableOpacity style={styles.likeBtn} onPress={toggleLike}>
                <Animated.View style={{ transform: [{ scale: likeScale }] }}>
                  <Ionicons
                    name={isLiked ? "heart" : "heart-outline"}
                    size={22}
                    color={isLiked ? "#ffffff" : "#64748b"}
                  />
                </Animated.View>
                <Text style={[styles.likeCount, isLiked && styles.likeCountActive]}>{likeCount}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.commentBtn} onPress={() => setShowComments((s) => !s)}>
                <Ionicons name="chatbubble-outline" size={22} color="#64748b" />
                <Text style={styles.commentCount}>{comments.length}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.shareBtn} onPress={handleShare}>
                <Ionicons name="share-social-outline" size={22} color="#64748b" />
              </TouchableOpacity>
            </View>

            {/* Comments */}
            {showComments && (
              <View style={styles.commentsSection}>
                {comments.filter((c) => !c.parent_id && !blockedUserIds.includes(c.user_id)).map((c, i) => (
                  <View key={c.id || i}>
                    {renderComment(c, i)}
                    <View style={styles.replyThread}>
                      {comments.filter((reply) => reply.parent_id === c.id).filter((reply) => !blockedUserIds.includes(reply.user_id)).map((reply, replyIndex) => renderComment(reply, replyIndex, true))}
                    </View>
                  </View>
                ))}
                {replyToComment && (
                  <View style={styles.replyingTo}>
                    <Text style={styles.replyingToText}>{language === "ru" ? `Ответ для ${replyToComment.username || ""}` : `Replying to ${replyToComment.username || ""}`}</Text>
                    <TouchableOpacity onPress={() => setReplyToComment(null)} hitSlop={8}><Ionicons name="close" size={15} color="#94a3b8" /></TouchableOpacity>
                  </View>
                )}
                <View style={styles.commentInputRow}>
                  <TextInput
                    style={styles.commentInput}
                    value={newComment}
                    onChangeText={setNewComment}
                    placeholder={replyToComment ? (language === "ru" ? "Написать ответ" : "Write a reply") : t("addComment")}
                    placeholderTextColor="#475569"
                    returnKeyType="send"
                    onSubmitEditing={submitComment}
                  />
                  <TouchableOpacity onPress={submitComment} disabled={submitting} style={{ padding: 8 }}>
                    {submitting
                      ? <ActivityIndicator size="small" color="#ffffff" />
                      : <Ionicons name="send-outline" size={18} color="#ffffff" />
                    }
                  </TouchableOpacity>
                </View>
              </View>
            )}

            {/* Details body */}
            <View style={styles.body}>
              {editing ? (
                <>
                  <TouchableOpacity style={styles.editPickerRow} onPress={() => { setEditSpeciesTab(getSpeciesHabitat(editSpecies)); setEditSpeciesModal(true); }}>
                    {editSpecies && speciesPhotos[editSpecies] && (
                      <ExpoImage source={speciesPhotos[editSpecies]} style={styles.editPickerThumb} contentFit="contain" />
                    )}
                    <View style={{ flex: 1 }}>
                      <Text style={styles.editPickerLabel}>{t("species")}</Text>
                      <Text style={styles.editPickerValue}>{getSpeciesLabel(editSpecies, language)}</Text>
                    </View>
                    <Ionicons name="chevron-forward" size={14} color="#475569" />
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.editPickerRow} onPress={() => { setEditGearTab(getGearPickerTab(editGear)); setEditGearModal(true); }}>
                    {editGear && gearPhotos[editGear] && (
                      <ExpoImage source={gearPhotos[editGear]} style={styles.editPickerThumb} contentFit="contain" />
                    )}
                    <View style={{ flex: 1 }}>
                      <Text style={styles.editPickerLabel}>{t("gear")}</Text>
                      <Text style={styles.editPickerValue}>{editGear ? getGearLabel(editGear, language) : t("gearNotSelected")}</Text>
                    </View>
                    <Ionicons name="chevron-forward" size={14} color="#475569" />
                  </TouchableOpacity>
                  <View style={styles.publicRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.publicLabel}>{language === "ru" ? "Сделать улов приватным" : "Make this catch private"}</Text>
                      <Text style={styles.publicSub}>{language === "ru" ? "Этот улов видите только вы" : "Only you can see this catch"}</Text>
                    </View>
                    <Switch
                      value={!editIsPublic}
                      onValueChange={(isPrivate) => setEditIsPublic(!isPrivate)}
                      trackColor={{ false: theme.colors.surfaceRaised, true: theme.colors.primaryMuted }}
                      thumbColor="#ffffff"
                    />
                  </View>
                  <TouchableOpacity
                    style={styles.editPickerRow}
                    onPress={() => {
                      if (editLocation) setEditLocationCenter([editLocation.lon, editLocation.lat]);
                      setEditLocationPickerVisible(true);
                    }}
                  >
                    <Ionicons name="location-outline" size={24} color="#38bdf8" />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.editPickerLabel}>{language === "ru" ? "Место улова" : "Catch location"}</Text>
                      <Text style={styles.editPickerValue}>
                        {editLocation ? `${editLocation.lat.toFixed(4)}, ${editLocation.lon.toFixed(4)}` : (language === "ru" ? "Укажите на карте" : "Set on map")}
                      </Text>
                    </View>
                    <Ionicons name="chevron-forward" size={14} color="#475569" />
                  </TouchableOpacity>
                      <View style={styles.editPhotosRow}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.editPickerLabel}>{language === "ru" ? "Фото" : "Photos"}</Text>
                          <Text style={styles.editPickerValue}>{language === "ru" ? "Добавьте до 5 дополнительных фото" : "Add up to 5 extra photos"}</Text>
                        </View>
                        {item?.imageUrl && !editPrimaryPhotoRemoved && (
                          <View style={styles.editPhotoThumbWrap}>
                            <ExpoImage source={{ uri: item.imageUrl }} contentFit="cover" style={styles.editPhotoThumb} />
                            <TouchableOpacity
                              onPress={() => setEditPrimaryPhotoRemoved(true)}
                              style={styles.editPhotoRemove}
                              accessibilityLabel={language === "ru" ? "Удалить главное фото" : "Remove main photo"}
                            >
                              <Ionicons name="close" size={12} color="#ffffff" />
                            </TouchableOpacity>
                          </View>
                        )}
                        {editExistingExtraPhotos.map((uri, index) => (
                          <View key={uri} style={styles.editPhotoThumbWrap}>
                            <ExpoImage source={{ uri }} contentFit="cover" style={styles.editPhotoThumb} />
                            <TouchableOpacity
                              onPress={() => setEditExistingExtraPhotos((current) => current.filter((_, i) => i !== index))}
                              style={styles.editPhotoRemove}
                              accessibilityLabel={language === "ru" ? "Удалить фото" : "Remove photo"}
                            >
                              <Ionicons name="close" size={12} color="#ffffff" />
                            </TouchableOpacity>
                          </View>
                        ))}
                        {editExtraPhotos.map((uri, index) => (
                      <View key={uri} style={styles.editPhotoThumbWrap}>
                        <ExpoImage source={{ uri }} contentFit="cover" style={styles.editPhotoThumb} />
                        <TouchableOpacity
                          onPress={() => setEditExtraPhotos((current) => current.filter((_, i) => i !== index))}
                          style={styles.editPhotoRemove}
                          accessibilityLabel={language === "ru" ? "Удалить выбранное фото" : "Remove selected photo"}
                        >
                          <Ionicons name="close" size={12} color="#ffffff" />
                        </TouchableOpacity>
                      </View>
                    ))}
                        {editExistingExtraPhotos.length + editExtraPhotos.length < 5 && (
                      <TouchableOpacity
                        onPress={pickExtraPhoto}
                        style={styles.editPhotoAdd}
                        accessibilityLabel={language === "ru" ? "Добавить дополнительное фото" : "Add an extra photo"}
                      >
                        <Ionicons name="add" size={22} color="#cbd5e1" />
                      </TouchableOpacity>
                    )}
                  </View>
                </>
              ) : (
                <>
                  {item?.description ? <Text style={styles.detailCaption}>{item.description}</Text> : null}
                  {displayedSpecies ? <View style={styles.detailSpeciesRow}>
                    {speciesPhotos[displayedSpecies] ? <ExpoImage source={speciesPhotos[displayedSpecies]} style={styles.detailSpeciesThumb} contentFit="contain" /> : null}
                    <Text style={styles.detailSpecies}>{getSpeciesLabel(displayedSpecies, language)}</Text>
                  </View> : null}
                  {displayedGear ? (
                    <View style={styles.detailGearRow}>
                      {gearPhotos[displayedGear] && (
                        <ExpoImage source={gearPhotos[displayedGear]} style={styles.detailGearThumb} contentFit="contain" />
                      )}
                      <Text style={styles.detailGear}>{getGearLabel(displayedGear, language)}</Text>
                    </View>
                  ) : null}
                  {displayedTackle.length > 0 && (
                    <View style={styles.tackleRow}>
                      {displayedTackle.map((entry) => (
                        <View key={entry.kind} style={styles.tackleItem}>
                          <View style={styles.tackleText}>
                            <Text style={styles.tackleLabel}>{getTackleKindLabel(entry.kind, language)}</Text>
                            <Text style={styles.tackleName} numberOfLines={2}>{entry.name}</Text>
                          </View>
                        </View>
                      ))}
                    </View>
                  )}
                </>
              )}
              {item?.waterBodyName ? (
                <TouchableOpacity
                  style={styles.waterBodyRow}
                  disabled={!item.waterBodyId}
                  onPress={() => {
                    if (!item.waterBodyId) return;
                    onClose();
                    router.push({ pathname: "/", params: { waterBodyId: item.waterBodyId } });
                  }}
                >
                  <Ionicons name="water-outline" size={18} color="#38bdf8" />
                  <View style={styles.waterBodyText}>
                    <Text style={styles.waterBodyLabel}>{t("waterBody")}</Text>
                    <Text style={styles.waterBodyName}>{item.waterBodyName}</Text>
                  </View>
                  {item.waterBodyId ? <Ionicons name="chevron-forward" size={16} color="#64748b" /> : null}
                </TouchableOpacity>
              ) : null}

              {editing ? (
                <>
                <Text style={styles.label}>{t("description")}</Text>
                <TextInput
                  style={styles.input}
                  value={editDescription}
                  onChangeText={setEditDescription}
                  multiline
                  textAlignVertical="top"
                  returnKeyType="done"
                  placeholderTextColor="#475569"
                  placeholder={t("descriptionPlaceholder")}
                />
                </>
              ) : null}

              <View style={styles.metricsRow}>
                <View style={styles.metricItem}>
                  <Text style={styles.label}>{t("length")}</Text>
                  {editing ? (
                    <TextInput
                      style={styles.input}
                      value={editLength}
                      onChangeText={setEditLength}
                      keyboardType="numeric"
                      returnKeyType="done"
                      placeholderTextColor="#475569"
                      placeholder="cm"
                    />
                  ) : (
                    <Text style={styles.value}>{displayedLength ? `${displayedLength} cm` : "--"}</Text>
                  )}
                </View>
                <View style={styles.metricItem}>
                  <Text style={styles.label}>{t("weight")}</Text>
                  {editing ? (
                    <TextInput
                      style={styles.input}
                      value={editWeight}
                      onChangeText={setEditWeight}
                      keyboardType="numeric"
                      returnKeyType="done"
                      placeholderTextColor="#475569"
                      placeholder="kg"
                    />
                  ) : (
                    <Text style={styles.value}>{displayedWeight ? `${displayedWeight} kg` : "--"}</Text>
                  )}
                </View>
              </View>

              <View style={styles.modalActions}>
                {editing ? (
                  <>
                    <TouchableOpacity style={styles.btnSave} onPress={handleSave} disabled={saving}>
                      {saving
                        ? <ActivityIndicator size="small" color="#fff" />
                        : <Text style={styles.btnText}>{t("save")}</Text>
                      }
                    </TouchableOpacity>
                    <TouchableOpacity style={styles.btnCancel} onPress={() => setEditing(false)}>
                      <Text style={styles.btnText}>{t("cancel")}</Text>
                    </TouchableOpacity>
                  </>
                ) : item?.isPublic !== false && item?.lat != null && item?.lon != null ? (
                  <TouchableOpacity
                    style={styles.btnMap}
                    onPress={() => {
                      onShowOnMap?.();
                      onClose();
                      requestIdleCallback(() => {
                        router.push({
                          pathname: "/",
                          params: { focusLat: item.lat, focusLon: item.lon, catchId: item.id },
                        });
                      });
                    }}
                  >
                    <Ionicons name="location-sharp" size={18} color="#fff" style={{ marginRight: 6 }} />
                    <Text style={styles.btnText}>{t("showOnMap")}</Text>
                  </TouchableOpacity>
                ) : (
                  <View style={styles.coordsWithheld}>
                    <Ionicons name="location-outline" size={16} color="#94a3b8" />
                    <Text style={styles.coordsWithheldText}>{language === "ru" ? "Пользователь решил не показывать координаты" : "The user chose not to share coordinates"}</Text>
                  </View>
                )}
              </View>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>

            <Modal visible={!!fullscreenPhoto} transparent presentationStyle="overFullScreen" animationType="fade" onRequestClose={() => setFullscreenPhoto(null)}>
          <View style={styles.fullscreenBackdrop}>
            {fullscreenPhoto ? <ExpoImage source={{ uri: fullscreenPhoto }} contentFit="contain" style={styles.fullscreenImage} /> : null}
            <TouchableOpacity
              style={[styles.fullscreenClose, { top: safeTop + 12 }]}
              onPress={() => setFullscreenPhoto(null)}
              accessibilityLabel={language === "ru" ? "Закрыть фото" : "Close photo"}
            >
              <Ionicons name="close" size={24} color="#ffffff" />
            </TouchableOpacity>
          </View>
            </Modal>

            <Modal visible={editLocationPickerVisible} animationType="slide" onRequestClose={() => setEditLocationPickerVisible(false)}>
              <View style={styles.locationPickerScreen}>
                <View style={[styles.locationPickerHeader, { paddingTop: safeTop + 12 }]}>
                  <TouchableOpacity onPress={() => setEditLocationPickerVisible(false)} style={styles.closeBtn} hitSlop={8}>
                    <Ionicons name="close" size={22} color="#e6eef8" />
                  </TouchableOpacity>
                  <Text style={styles.locationPickerTitle}>{language === "ru" ? "Укажите место улова" : "Set catch location"}</Text>
                  <View style={{ width: 44 }} />
                </View>
                <View style={{ flex: 1 }}>
                  {mapboxReady ? (
                    <MapboxGL.MapView
                      style={{ flex: 1 }}
                      styleURL="mapbox://styles/mapbox/streets-v12"
                      scaleBarEnabled={false}
                      localizeLabels={{ locale: language }}
                      onMapIdle={(state) => {
                        const [lon, lat] = state.properties.center;
                        setEditLocation({ lat, lon });
                      }}
                    >
                      <MapboxGL.Camera centerCoordinate={editLocationCenter} zoomLevel={12} animationMode="none" animationDuration={0} />
                    </MapboxGL.MapView>
                  ) : (
                    <View style={styles.locationPickerLoading}><ActivityIndicator color="#ffffff" /></View>
                  )}
                  <View pointerEvents="none" style={styles.locationPickerPin}>
                    <Ionicons name="location-sharp" size={38} color="#ef4444" style={{ marginBottom: 28 }} />
                  </View>
                </View>
                <View style={styles.locationPickerFooter}>
                  {editLocation ? <Text style={styles.locationPickerCoords}>{editLocation.lat.toFixed(4)}, {editLocation.lon.toFixed(4)}</Text> : null}
                  <TouchableOpacity
                    disabled={!editLocation}
                    onPress={() => setEditLocationPickerVisible(false)}
                    style={[styles.locationPickerConfirm, !editLocation && styles.locationPickerConfirmDisabled]}
                  >
                    <Text style={styles.locationPickerConfirmText}>{t("locationPickerConfirm")}</Text>
                  </TouchableOpacity>
                </View>
              </View>
            </Modal>

        {/* Species picker */}
        <Modal
          visible={editSpeciesModal}
          animationType="slide"
          transparent={false}
          statusBarTranslucent
          onRequestClose={() => { setEditSpeciesModal(false); setEditSpeciesSearch(""); }}
        >
          <SafeAreaView edges={["left", "right", "bottom"]} style={[styles.pickerModal, { paddingTop: safeTop }]}>
            <View style={styles.pickerHeader}>
              <Text style={styles.pickerTitle}>{t("selectSpecies")}</Text>
              <TouchableOpacity onPress={() => { setEditSpeciesModal(false); setEditSpeciesSearch(""); }} style={styles.closeBtn} hitSlop={8}>
                <Ionicons name="close" size={18} color="#64748b" />
              </TouchableOpacity>
            </View>
            <View style={styles.pickerSearch}>
              <Ionicons name="search-outline" size={14} color="#64748b" style={{ marginRight: 8 }} />
              <TextInput
                style={styles.pickerSearchInput}
                placeholder={language === "ru" ? "Поиск..." : "Search..."}
                placeholderTextColor="#475569"
                value={editSpeciesSearch}
                onChangeText={setEditSpeciesSearch}
                autoCorrect={false}
                keyboardAppearance="dark"
                clearButtonMode="while-editing"
              />
            </View>
            <View style={styles.speciesTabRow}>
              {(["freshwater", "saltwater"] as SpeciesHabitat[]).map((tab) => (
                <TouchableOpacity
                  key={tab}
                  style={[styles.speciesTabBtn, editSpeciesTab === tab && styles.speciesTabBtnActive]}
                  onPress={() => setEditSpeciesTab(tab)}
                >
                  <Text style={[styles.speciesTabText, editSpeciesTab === tab && styles.speciesTabTextActive]}>
                    {t(tab)}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
            <FlatList
              data={getSpeciesOptions(language).filter(s => {
                if (s.habitat !== editSpeciesTab) return false;
                if (!editSpeciesSearch.trim()) return true;
                const q = editSpeciesSearch.toLowerCase();
                return s.labelRu.toLowerCase().includes(q) || s.labelEn.toLowerCase().includes(q) || s.scientificName.toLowerCase().includes(q);
              })}
              keyExtractor={s => s.id}
              keyboardShouldPersistTaps="handled"
              renderItem={({ item: s }) => (
                <Pressable
                  onPress={() => { setEditSpecies(s.id); setEditSpeciesModal(false); setEditSpeciesSearch(""); }}
                  style={({ pressed }) => pressed ? { backgroundColor: "#061420" } : undefined}
                >
                  <View style={styles.pickerItem}>
                    {speciesPhotos[s.id] ? (
                      <ExpoImage source={speciesPhotos[s.id]} style={styles.pickerItemImg} contentFit="contain" />
                    ) : (
                      <View style={styles.pickerItemImgPlaceholder}>
                        <Ionicons name="help-circle-outline" size={20} color="#334155" />
                      </View>
                    )}
                    <View style={{ flex: 1 }}>
                      <Text style={styles.pickerItemText}>{s.label}</Text>
                      <Text style={styles.pickerItemSub}>{s.scientificName}</Text>
                    </View>
                  </View>
                </Pressable>
              )}
            />
          </SafeAreaView>
        </Modal>

        {/* Gear picker */}
        <Modal
          visible={editGearModal}
          animationType="slide"
          transparent={false}
          statusBarTranslucent
          onRequestClose={() => { setEditGearModal(false); setEditGearSearch(""); }}
        >
          <SafeAreaView edges={["left", "right", "bottom"]} style={[styles.pickerModal, { paddingTop: safeTop }]}>
            <View style={styles.pickerHeader}>
              <Text style={styles.pickerTitle}>{t("selectGear")}</Text>
              <TouchableOpacity onPress={() => { setEditGearModal(false); setEditGearSearch(""); }} style={styles.closeBtn} hitSlop={8}>
                <Ionicons name="close" size={18} color="#64748b" />
              </TouchableOpacity>
            </View>
            <View style={styles.pickerSearch}>
              <Ionicons name="search-outline" size={14} color="#64748b" style={{ marginRight: 8 }} />
              <TextInput
                style={styles.pickerSearchInput}
                placeholder={language === "ru" ? "Поиск..." : "Search..."}
                placeholderTextColor="#475569"
                value={editGearSearch}
                onChangeText={setEditGearSearch}
                autoCorrect={false}
                keyboardAppearance="dark"
                clearButtonMode="while-editing"
              />
            </View>
            <View style={styles.speciesTabRow} accessibilityRole="tablist">
              {(["lure", "bait"] as GearPickerTab[]).map((tab) => (
                <TouchableOpacity
                  key={tab}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: editGearTab === tab }}
                  style={[styles.speciesTabBtn, editGearTab === tab && styles.speciesTabBtnActive]}
                  onPress={() => setEditGearTab(tab)}
                >
                  <Text style={[styles.speciesTabText, editGearTab === tab && styles.speciesTabTextActive]}>
                    {t(tab === "lure" ? "gearCategoryLure" : "gearCategoryBait")}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
            <FlatList
              data={filterGearOptions(language, editGearTab, editGearSearch)}
              keyExtractor={g => g.id}
              keyboardShouldPersistTaps="handled"
              renderItem={({ item: g }) => (
                <Pressable
                  onPress={() => { setEditGear(g.id); setEditGearModal(false); setEditGearSearch(""); }}
                  style={({ pressed }) => pressed ? { backgroundColor: "#061420" } : undefined}
                >
                  <View style={styles.pickerItem}>
                    {gearPhotos[g.id] ? (
                      <ExpoImage source={gearPhotos[g.id]} style={styles.pickerItemImg} contentFit="contain" />
                    ) : (
                      <View style={[styles.pickerItemImgPlaceholder, { borderWidth: 1.5, borderColor: GEAR_CATEGORY_COLOR[g.category] }]}>
                        <Ionicons name={GEAR_CATEGORY_ICON[g.category] as any} size={22} color={GEAR_CATEGORY_COLOR[g.category]} />
                      </View>
                    )}
                    <View style={{ flex: 1 }}>
                      <Text style={styles.pickerItemText}>{g.label}</Text>
                    </View>
                  </View>
                </Pressable>
              )}
            />
          </SafeAreaView>
        </Modal>

      </Modal>

    </>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.colors.background },
  photoCarousel: { position: "relative" },
  photoCarouselArrow: { position: "absolute", top: 126, width: 28, height: 28, borderRadius: 14, backgroundColor: "rgba(0,0,0,0.42)", alignItems: "center", justifyContent: "center" },
  photoCarouselArrowLeft: { left: 10 },
  photoCarouselArrowRight: { right: 10 },
  catchPhotoPage: { width: SCREEN_WIDTH, height: 280 },
  catchPhotoPressable: { flex: 1 },
  photoLikeOverlay: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, alignItems: "center", justifyContent: "center" },
  catchPhoto: { flex: 1, backgroundColor: theme.colors.surface, overflow: "hidden" },
  catchPhotoImage: { width: "100%", height: "100%" },
  catchPhotoLoader: {
    position: "absolute", top: 0, right: 0, bottom: 0, left: 0,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: theme.colors.surface,
  },
  photoLoadingOverlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: 280,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: theme.colors.surface,
  },
  fullscreenBackdrop: { flex: 1, backgroundColor: "#000000", alignItems: "center", justifyContent: "center" },
  fullscreenImage: { width: "100%", height: "100%" },
  fullscreenClose: { position: "absolute", right: 16, width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(0,0,0,0.4)" },
  locationPickerScreen: { flex: 1, backgroundColor: theme.colors.background },
  locationPickerHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 12, paddingBottom: 12 },
  locationPickerTitle: { color: "#ffffff", fontSize: 16, fontWeight: "700" },
  locationPickerLoading: { flex: 1, alignItems: "center", justifyContent: "center" },
  locationPickerPin: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, alignItems: "center", justifyContent: "center" },
  locationPickerFooter: { padding: 16, gap: 10 },
  locationPickerCoords: { color: "#cbd5e1", fontSize: 14, textAlign: "center" },
  locationPickerConfirm: { backgroundColor: theme.colors.primaryDark, borderRadius: theme.radius.control, paddingVertical: 14, alignItems: "center" },
  locationPickerConfirmDisabled: { opacity: 0.45 },
  locationPickerConfirmText: { color: "#ffffff", fontWeight: "700", fontSize: 15 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: "#1e293b",
  },
  closeBtn: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  headerTitle: {
    color: "#e6eef8",
    fontSize: 17,
    fontWeight: "700",
    flex: 1,
    textAlign: "center",
    marginHorizontal: 8,
  },
  content: { paddingBottom: 40 },
  userRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 20, paddingVertical: 12 },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "#0f3460",
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  avatarImg: { width: 40, height: 40, borderRadius: 20 },
  avatarText: { color: "#ffffff", fontWeight: "700", fontSize: 15 },
  userName: { color: "#e6eef8", fontSize: 15, fontWeight: "600" },
  userDate: { color: "#bfc0c1", fontSize: 14, fontWeight: "500", marginLeft: "auto" as any },
  userHandle: { color: "#94a3b8", fontSize: 13 },
  dotRow: { flexDirection: "row", justifyContent: "center", marginTop: 8, gap: 6 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: "#334155" },
  dotActive: { backgroundColor: "#ffffff", width: 16 },
  likeCommentRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 20,
    paddingVertical: 12,
    gap: 24,
    borderBottomWidth: 1,
    borderBottomColor: "#1e293b",
  },
  likeBtn: { flexDirection: "row", alignItems: "center", gap: 7 },
  commentBtn: { flexDirection: "row", alignItems: "center", gap: 7 },
  shareBtn: { flexDirection: "row", alignItems: "center", marginLeft: "auto" as any },
  likeCount: { color: "#94a3b8", fontSize: 15, fontWeight: "600" },
  likeCountActive: { color: "#ffffff" },
  commentCount: { color: "#94a3b8", fontSize: 15, fontWeight: "600" },
  commentsSection: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 4,
    borderBottomWidth: 1,
    borderBottomColor: "#1e293b",
  },
  commentRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 6,
    marginBottom: 8,
    justifyContent: "flex-start",
  },
  commentAvatar: {
    width: 28, height: 28, borderRadius: 14,
    backgroundColor: "#0f3460",
    alignItems: "center", justifyContent: "center",
    overflow: "hidden",
  },
  commentAvatarImg: { width: 28, height: 28, borderRadius: 14 },
  commentAvatarText: { color: "#ffffff", fontSize: 10, fontWeight: "700" },
  commentRowOwn: {
    justifyContent: "flex-end",
  },
  replyThread: { marginLeft: 24 },
  replyRow: { marginBottom: 6 },
  commentBubble: {
    maxWidth: "78%",
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  commentBubbleOther: {
    backgroundColor: "#1e293b",
    borderBottomLeftRadius: 4,
  },
  commentBubbleOwn: {
    backgroundColor: theme.colors.primaryDark,
    borderBottomRightRadius: 4,
  },
  commentHeader: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 2 },
  commentUsername: { color: "#cbd5e1", fontSize: 11, fontWeight: "600" },
  commentDate: { color: "#94a3b8", fontSize: 10 },
  commentText: { color: "#e2e8f0", fontSize: 14 },
  commentMeta: { flexDirection: "row", alignItems: "center", marginTop: 4 },
  commentLikeBtn: { flexDirection: "row", alignItems: "center", gap: 3 },
  commentLikeCount: { color: "#94a3b8", fontSize: 10, fontWeight: "600" },
  commentLikeCountActive: { color: "#ffffff" },
  replyBtn: { marginLeft: 12 },
  replyBtnText: { color: "#94a3b8", fontSize: 10, fontWeight: "600" },
  replyingTo: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 10, paddingHorizontal: 4 },
  replyingToText: { color: "#94a3b8", fontSize: 12 },
  commentInputRow: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#1e293b",
    borderRadius: 10,
    paddingHorizontal: 12,
    marginTop: 10,
    marginBottom: 6,
  },
  commentInput: { flex: 1, color: "#e6eef8", fontSize: 14, paddingVertical: 10 },
  body: { paddingHorizontal: 20, paddingTop: 16 },
  detailCaption: { color: "#ffffff", fontSize: 18, lineHeight: 25, marginBottom: 8 },
  detailSpeciesRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  detailSpeciesThumb: { width: 56, height: 56 },
  detailSpecies: { color: "#94a3b8", fontSize: 14, fontWeight: "600" },
  detailGearRow: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: 4, marginBottom: 8, alignSelf: "flex-start" },
  detailGearThumb: { width: 56, height: 56 },
  detailGear: { color: "#ffffff", fontSize: 18, fontWeight: "600" },
  tackleRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 4, marginBottom: 8 },
  tackleItem: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 10, paddingVertical: 8, borderRadius: theme.radius.control, backgroundColor: theme.colors.surface },
  tackleText: { maxWidth: 260 },
  tackleLabel: { color: "#94a3b8", fontSize: 11, lineHeight: 14 },
  tackleName: { color: "#e6eef8", fontSize: 14, fontWeight: "600", marginTop: 1 },
  waterBodyRow: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 8, padding: 12, borderRadius: 10, backgroundColor: "#0c3147" },
  waterBodyText: { flex: 1 },
  waterBodyLabel: { color: "#94a3b8", fontSize: 12 },
  waterBodyName: { color: "#e6eef8", fontSize: 15, fontWeight: "600", marginTop: 2 },
  label: { color: "#fff", fontSize: 16, fontWeight: "600", marginTop: 16 },
  value: { color: "#cbd5e1", fontSize: 14, marginTop: 4 },
  metricsRow: { flexDirection: "row", gap: 12 },
  metricItem: { flex: 1 },
  input: { backgroundColor: "#1e293b", color: "#fff", padding: 8, borderRadius: theme.radius.control, marginTop: 4, minHeight: 40 },
  publicRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: theme.colors.surface,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginTop: 20,
  },
  publicLabel: { color: "#e6eef8", fontSize: 15, fontWeight: "600", marginBottom: 2 },
  publicSub: { color: "#94a3b8", fontSize: 12 },
  modalActions: { flexDirection: "row", gap: 12, marginTop: 24 },
  btnSave: {
    backgroundColor: theme.colors.primaryDark,
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderRadius: theme.radius.control,
    alignItems: "center",
    justifyContent: "center",
    flex: 1,
  },
  btnCancel: {
    backgroundColor: "#1e293b",
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    flex: 1,
  },
  btnMap: {
    backgroundColor: theme.colors.primaryDark,
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderRadius: theme.radius.control,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    flex: 1,
  },
  coordsWithheld: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, flex: 1, paddingVertical: 14 },
  coordsWithheldText: { color: "#94a3b8", fontSize: 13, textAlign: "center" },
  btnText: { color: "#cbd5e1", fontWeight: "700", fontSize: 15 },
  dropdownMenu: {
    position: "absolute",
    top: 46,
    right: 0,
    backgroundColor: theme.colors.surface,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#1e293b",
    minWidth: 150,
    zIndex: 100,
    elevation: 8,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.4,
    shadowRadius: 8,
  },
  dropdownItem: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 14 },
  dropdownItemText: { color: "#cbd5e1", fontSize: 15, fontWeight: "600" },
  dropdownDivider: { height: 1, backgroundColor: "#1e293b" },
  editPickerRow: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: theme.colors.surface,
    borderRadius: 10,
    padding: 12,
    marginBottom: 10,
    gap: 12,
  },
  editPickerThumb: { width: 44, height: 44 },
  editPickerLabel: { color: "#94a3b8", fontSize: 12, marginBottom: 2 },
  editPickerValue: { color: "#e6eef8", fontSize: 15, fontWeight: "600" },
  editPhotosRow: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: theme.colors.surface, borderRadius: 10, padding: 12, marginBottom: 10 },
  editPhotoThumbWrap: { position: "relative" },
  editPhotoThumb: { width: 44, height: 44, borderRadius: 6 },
  editPhotoRemove: { position: "absolute", top: -5, right: -5, width: 18, height: 18, borderRadius: 9, backgroundColor: "#475569", alignItems: "center", justifyContent: "center" },
  editPhotoAdd: { width: 44, height: 44, borderRadius: 6, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "#475569" },
  pickerModal: { flex: 1, backgroundColor: theme.colors.background },
  pickerHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingVertical: 14 },
  pickerTitle: { color: "#ffffff", fontSize: 16, fontWeight: "700" },
  pickerSearch: { flexDirection: "row", alignItems: "center", backgroundColor: "#0f2236", borderRadius: 10, marginHorizontal: 12, marginBottom: 8, paddingHorizontal: 12, paddingVertical: 8 },
  pickerSearchInput: { flex: 1, color: "#e6eef8", fontSize: 15, padding: 0 },
  speciesTabRow: {
    flexDirection: "row",
    backgroundColor: "#0f2236",
    borderRadius: 10,
    marginHorizontal: 12,
    marginBottom: 8,
    padding: 3,
  },
  speciesTabBtn: { flex: 1, alignItems: "center", borderRadius: 8, paddingVertical: 9 },
  speciesTabBtnActive: { backgroundColor: theme.colors.primaryDark },
  speciesTabText: { color: "#94a3b8", fontSize: 13, fontWeight: "700" },
  speciesTabTextActive: { color: "#ffffff" },
  pickerItem: { flexDirection: "row", alignItems: "center", paddingVertical: 10, paddingHorizontal: 16, borderBottomColor: theme.colors.border, borderBottomWidth: 1, gap: 12 },
  pickerItemImg: { width: 76, height: 56, flexShrink: 0 },
  pickerItemImgPlaceholder: { width: 76, height: 56, borderRadius: 8, backgroundColor: "#0f2236", alignItems: "center", justifyContent: "center", flexShrink: 0 },
  pickerItemText: { color: "#e6eef8", fontSize: 16 },
  pickerItemSub: { color: "#94a3b8", fontSize: 13, fontStyle: "italic", marginTop: 3 },
});
