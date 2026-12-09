import { Ionicons } from "@expo/vector-icons";
import { Image } from "expo-image";
import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useMemo, useState } from "react";
import { ActivityIndicator, BackHandler, Pressable, ScrollView, StatusBar, StyleSheet, TextInput, View } from "react-native";
import Animated, { FadeIn, FadeInRight, useReducedMotion } from "react-native-reanimated";
import { SafeAreaView } from "react-native-safe-area-context";

import { Text } from "@/components/AppText";
import { getJournalDescription, getJournalWarning, getTypicalAdultSizeCm, getTypicalAdultWeightKg } from "@/assets/journaldesc";
import { useAuth } from "@/lib/auth";
import { parseBadges } from "@/lib/badges";
import { useLanguage } from "@/lib/language";
import { parsePhotoCatches } from "@/lib/photoCatches";
import { getSpeciesOptions } from "@/lib/species";
import { getGearOptions } from "@/lib/gear";
import speciesPhotos from "@/lib/speciesPhotos";
import { getCatches, type CatchItem } from "@/lib/storage";
import CatchDetailModal, { type CatchDetail } from "@/components/CatchDetailModal";
import { pb } from "@/lib/pocketbase";

type Chapter = "index" | "freshwater" | "saltwater" | "unknown";
type SpeciesGroup = { id: string; label: string; scientificName: string; habitat: Exclude<Chapter, "index">; catches: CatchItem[] };

export default function Journal() {
  const router = useRouter();
  const { language } = useLanguage();
  const ru = language === "ru";
  const reducedMotion = useReducedMotion();
  const { user } = useAuth();
  const [catches, setCatches] = useState<CatchItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [chapter, setChapter] = useState<Chapter>("index");
  const [caughtOnly, setCaughtOnly] = useState(false);
  const [sortByCatchCount, setSortByCatchCount] = useState(false);
  const [speciesSearch, setSpeciesSearch] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [detailCatch, setDetailCatch] = useState<CatchDetail | null>(null);

  useFocusEffect(useCallback(() => {
    const entry = StatusBar.pushStackEntry({ barStyle: "dark-content" });
    return () => StatusBar.popStackEntry(entry);
  }, []));

  useFocusEffect(useCallback(() => {
    let active = true;
    void getCatches().then((items) => { if (active) { setCatches(items); setLoading(false); } });
    return () => { active = false; };
  }, []));

  const groups = useMemo(() => {
    const options = getSpeciesOptions(language);
    const result = new Map<string, SpeciesGroup>(options.filter((option) => !["spongebob", "patrick"].includes(option.id)).map((option) => [option.id, { id: option.id, label: option.label, scientificName: option.scientificName, habitat: option.habitat, catches: [] }]));
    const sorted = [...catches].sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0));
    for (const item of sorted) {
      const photoSpecies = parsePhotoCatches(item.photoCatches ?? item.photo_catches).map((entry) => entry?.species).filter((value): value is string => !!value?.trim());
      const values = [...new Set(photoSpecies.length ? photoSpecies : item.species?.trim() ? [item.species] : [])];
      if (!values.length) values.push("");
      const seen = new Set<string>();
      for (const value of values) {
        const option = options.find((species) => [species.id, species.labelEn, species.labelRu].some((name) => name.toLowerCase() === value.toLowerCase()));
        const id = option?.id ?? (value ? `other:${value.toLowerCase()}` : "unknown");
        if (seen.has(id)) continue;
        seen.add(id);
        const group = result.get(id) ?? { id, label: option?.label ?? (value || (ru ? "Без вида" : "Unidentified")), scientificName: option?.scientificName ?? "", habitat: option?.habitat ?? "unknown", catches: [] };
        group.catches.push(item);
        result.set(id, group);
      }
    }
    return [...result.values()].sort((a, b) => a.label.localeCompare(b.label, language === "ru" ? "ru" : "en"));
  }, [catches, language, ru]);

  const selectedGroup = groups.find((group) => group.id === selected);
  const selectedSpeciesArt = selectedGroup ? speciesPhotos[selectedGroup.id] : undefined;
  const selectedSpeciesDescription = getJournalDescription(selectedGroup?.id, language);
  const selectedSpeciesWarning = getJournalWarning(selectedGroup?.id, language);
  const selectedSpeciesSize = getTypicalAdultSizeCm(selectedGroup?.id);
  const selectedSpeciesWeight = getTypicalAdultWeightKg(selectedGroup?.id);
  const topLures = useMemo(() => {
    if (!selectedGroup) return [];
    const lureOptions = getGearOptions(language).filter((gear) => gear.category === "lure");
    const counts = new Map<string, number>();
    for (const item of selectedGroup.catches) {
      const gearId = item.gear ?? item.gear_id ?? item.gearId;
      if (typeof gearId === "string" && lureOptions.some((gear) => gear.id === gearId)) {
        counts.set(gearId, (counts.get(gearId) ?? 0) + 1);
      }
    }
    return lureOptions
      .filter((gear) => counts.has(gear.id))
      .map((gear) => ({ ...gear, count: counts.get(gear.id) ?? 0 }))
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
      .slice(0, 5);
  }, [selectedGroup, language]);
  const searchTerm = speciesSearch.trim().toLowerCase();
  const visibleGroups = groups.filter((group) =>
    (chapter === "index" || group.habitat === chapter)
    && (!caughtOnly || group.catches.length > 0)
    && (!searchTerm || group.label.toLowerCase().includes(searchTerm) || group.scientificName.toLowerCase().includes(searchTerm))
  ).sort((a, b) => sortByCatchCount
    ? b.catches.length - a.catches.length || a.label.localeCompare(b.label, language === "ru" ? "ru" : "en")
    : a.label.localeCompare(b.label, language === "ru" ? "ru" : "en"));
  const goBack = useCallback(() => {
    if (selected) { setSelected(null); return true; }
    if (chapter !== "index") { setChapter("index"); return true; }
    if (router.canGoBack()) router.back(); else router.replace("/(tabs)/profile");
    return true;
  }, [chapter, router, selected]);
  useFocusEffect(useCallback(() => {
    const subscription = BackHandler.addEventListener("hardwareBackPress", goBack);
    return () => subscription.remove();
  }, [goBack]));

  const imageUri = (item: CatchItem) => item.imageUrl ?? item.pbImageUrl ?? item.image_uri ?? item.image;
  const dateLabel = (value: string) => {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString(ru ? "ru-RU" : "en-US", { day: "numeric", month: "short", year: "numeric" });
  };
  const countLabel = (count: number) => ru ? `Поймано: ${count}` : `${count} ${count === 1 ? "catch" : "catches"}`;
  function toCatchDetail(item: CatchItem): CatchDetail {
    return {
      id: item.id,
      userId: item.user_id ?? user?.id,
      imageUrl: imageUri(item),
      extraPhotos: item.extraPhotos ?? [],
      photoCatches: item.photo_catches ?? item.photoCatches,
      species: item.species,
      description: item.description,
      length: item.length_cm != null ? String(item.length_cm) : item.length ?? "",
      weight: item.weight_kg != null ? String(item.weight_kg) : item.weight ?? "",
      date: item.created_at ?? item.date,
      gear: item.gear ?? item.gear_id ?? item.gearId,
      username: item._username ?? user?.username,
      name: item._name ?? user?.name,
      verified: item._badges ? item._badges.includes("verified") : parseBadges(user?.badges).includes("verified"),
      avatarUrl: item._avatarUrl ?? (user?.avatar ? `${pb.baseURL}/api/files/_pb_users_auth_/${user.id}/${user.avatar}?thumb=200x200` : undefined),
      lat: item.lat ?? null,
      lon: item.lon ?? null,
      waterBodyId: item.water_body_id ?? item.waterBodyId,
      waterBodyName: item.water_body_name ?? item.waterBodyName,
      rod: item.rod ?? null,
      reel: item.reel ?? null,
      isPublic: item.is_public ?? item.isPublic,
    };
  }

  const openDetail = (item: CatchItem) => { setDetailCatch(toCatchDetail(item)); };
  const closeDetail = () => setDetailCatch(null);

  return (
    <SafeAreaView style={styles.screen} edges={["top", "left", "right"]}>
      <View style={styles.topbar}>
        <Pressable onPress={goBack} accessibilityRole="button" accessibilityLabel={ru ? "Назад" : "Go back"} style={styles.back}><Ionicons name="arrow-back" size={22} color="#39352c" /></Pressable>
        <Text style={styles.topTitle}>{ru ? "ДНЕВНИК РЫБОЛОВА" : "THE FISHING JOURNAL"}</Text>
        <View style={styles.back} />
      </View>
      <View style={styles.book}>
        <Animated.View key={`${chapter}:${selected ?? ""}`} entering={reducedMotion ? FadeIn.duration(120) : FadeInRight.duration(260)} style={styles.page}>
          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.pageContent}>
            {loading ? <ActivityIndicator color="#665a43" style={styles.loader} /> : selectedGroup ? (
              <>
                <View style={styles.detailHeading}>
                  <Text style={styles.heading}>{selectedGroup.label}</Text>
                </View>
                {!!selectedGroup.scientificName && <Text style={styles.scientific}>{selectedGroup.scientificName}</Text>}
                {selectedSpeciesArt && <Image source={selectedSpeciesArt} style={styles.selectedSpeciesArt} contentFit="contain" accessibilityLabel={selectedGroup.label} />}
                {selectedSpeciesDescription && <>
                  <Text style={styles.speciesDescriptionLabel}>{ru ? "ГДЕ ИСКАТЬ · ЧЕМ ПИТАЕТСЯ · КАК ЛОВИТЬ" : "WHERE TO FIND IT · DIET · HOW TO FISH"}</Text>
                  <Text style={styles.speciesDescriptionText}>{selectedSpeciesDescription}</Text>

                  {!!selectedSpeciesWarning && (
                  <View style={styles.warningBox}>
                    <Ionicons name="warning" size={17} color="#9d4c32" />
                    <Text style={styles.warningText}>{selectedSpeciesWarning}</Text>
                  </View>
                )}
                
                  {selectedSpeciesSize && <Text style={styles.fishstats}>{ru ? `Длина: ${selectedSpeciesSize} см` : `Length: ${selectedSpeciesSize} cm`}</Text>
                  }
                </>}
                {selectedSpeciesWeight && <Text style={styles.fishstats}>{ru ? `Вес: ${selectedSpeciesWeight} кг` : `Weight: ${selectedSpeciesWeight} kg`}</Text>}
                
                
                <Text style={styles.sectionLabel}>{ru ? "ЛУЧШИЕ ПРИМАНКИ" : "TOP LURES"}</Text>
                {topLures.length ? topLures.map((topLure) => (
                  <View key={topLure.id} style={styles.lureRow} accessibilityLabel={`${topLure.label}: ${topLure.count}`}>
                    <Text style={styles.lureName}>{topLure.label}</Text>
                    <Text style={styles.lureCount}>{topLure.count}</Text>
                  </View>
                )) : <Text style={styles.empty}>{ru ? "Добавьте приманку к улову, чтобы увидеть статистику." : "Add a lure to a catch to see its stats."}</Text>}
                <View style={styles.rule} />
                <Text style={styles.body}>{selectedGroup.catches.length ? countLabel(selectedGroup.catches.length) : (ru ? "Этот вид ещё не пойман." : "This species has not been caught yet.")}</Text>
                <Text style={styles.sectionLabel}>{ru ? "ЗАПИСИ ОБ УЛОВАХ" : "CATCH RECORDS"}</Text>
                {!selectedGroup.catches.length && <Text style={styles.empty}>{ru ? "Поймайте представителя этого вида, чтобы добавить первую запись." : "Catch one to add the first record to this page."}</Text>}
                {selectedGroup.catches.map((item) => (
                  <Pressable key={item.id} accessibilityRole="button" onPress={() => openDetail(item)} style={styles.record}>
                    {imageUri(item) ? <Image source={{ uri: imageUri(item) }} style={styles.recordPhoto} contentFit="cover" /> : <View style={[styles.recordPhoto, styles.photoEmpty]}><Ionicons name="image-outline" size={22} color="#81765f" /></View>}
                    <View style={styles.recordInfo}><Text style={styles.recordDate}>{dateLabel(item.date) || (ru ? "Дата не указана" : "Date unavailable")}</Text><Text style={styles.body}>{[item.length ? `${item.length} cm` : "", item.weight ? `${item.weight} kg` : ""].filter(Boolean).join("  ·  ") || (ru ? "Запись в журнале" : "A catch in your journal")}</Text></View>
                  </Pressable>
                ))}
              </>
            ) : (
              <>
                <View style={styles.speciesSearch}>
                  <Ionicons name="search" size={18} color="#82745d" />
                  <TextInput
                    accessibilityLabel={ru ? "Поиск по названию рыбы" : "Search fish by name"}
                    placeholder={ru ? "Найти рыбу" : "Search fish"}
                    placeholderTextColor="#948873"
                    value={speciesSearch}
                    onChangeText={setSpeciesSearch}
                    returnKeyType="search"
                    style={styles.speciesSearchInput}
                  />
                  {!!speciesSearch && <Pressable accessibilityRole="button" accessibilityLabel={ru ? "Очистить поиск" : "Clear search"} onPress={() => setSpeciesSearch("")} hitSlop={8}><Ionicons name="close-circle" size={18} color="#82745d" /></Pressable>}
                </View>
                <View style={styles.stats}><View><Text style={styles.statNumber}>{visibleGroups.length}</Text><Text style={styles.statLabel}>{ru ? "ВИДОВ" : "SPECIES"}</Text></View><View style={styles.statDivider} /><View><Text style={styles.statNumber}>{catches.length}</Text><Text style={styles.statLabel}>{ru ? "ПОЙМАНО" : "CAUGHT"}</Text></View></View>
                <Text style={styles.sectionLabel}>{ru ? "КОЛЛЕКЦИЯ ВИДОВ" : "SPECIES COLLECTION"}</Text>
                <View style={styles.filters}>
                  {(["index", "freshwater", "saltwater"] as const).map((filter) => (
                    <Pressable key={filter} accessibilityRole="button" accessibilityState={{ selected: chapter === filter }} onPress={() => setChapter(filter)} style={[styles.filter, chapter === filter && styles.filterSelected]}>
                      <Text style={[styles.filterText, chapter === filter && styles.filterTextSelected]}>{filter === "index" ? (ru ? "Все" : "All") : filter === "freshwater" ? (ru ? "Пресные" : "Freshwater") : (ru ? "Морские" : "Saltwater")}</Text>
                    </Pressable>
                  ))}
                  <Pressable key="caughtOnly" accessibilityRole="button" accessibilityState={{ selected: caughtOnly }} onPress={() => setCaughtOnly(!caughtOnly)} style={[styles.filter, caughtOnly && styles.filterSelected]}>
                    <Text style={[styles.filterText, caughtOnly && styles.filterTextSelected]}>{ru ? "Только пойманные" : "Caught only"}</Text>
                  </Pressable>
                  <Pressable key="sortByCatchCount" accessibilityRole="button" accessibilityState={{ selected: sortByCatchCount }} onPress={() => setSortByCatchCount((value) => !value)} style={[styles.filter, sortByCatchCount && styles.filterSelected]}>
                    <Text style={[styles.filterText, sortByCatchCount && styles.filterTextSelected]}>{sortByCatchCount ? (ru ? "По количеству" : "Most caught") : (ru ? "А–Я" : "A–Z")}</Text>
                  </Pressable>
                </View>
                <View style={styles.speciesGrid}>
                {visibleGroups.map((group) => {
                  const caught = group.catches.length > 0;
                  const art = speciesPhotos[group.id];
                  const hasSilhouette = art && group.id !== "atlantic_wolffish";
                   return <Pressable key={group.id} accessibilityRole="button" accessibilityState={{ disabled: false }} accessibilityLabel={`${group.label}, ${caught ? countLabel(group.catches.length) : (ru ? "ещё не пойман" : "not caught yet")}`} accessibilityHint={caught ? undefined : (ru ? "Открыть информацию о виде" : "Open species details")} onPress={() => setSelected(group.id)} style={styles.speciesRow}>
                    <View style={styles.speciesArt}>{hasSilhouette || (art && caught) ? <Image source={art} style={[styles.fishImage, !caught && { tintColor: "#817b6e", opacity: 0.62 }]} contentFit="contain" /> : <Ionicons name="fish" size={36} color={caught ? "#716247" : "#a19a8c"} />}</View>
                       <View style={styles.speciesNameRow}>
                         <Text style={[styles.speciesName, !caught && styles.uncaughtText]} numberOfLines={2}>{group.label}</Text>
                       </View>
                       {!!group.catches.length && <Text style={styles.speciesCatchCount} accessibilityLabel={countLabel(group.catches.length)}>{countLabel(group.catches.length)}</Text>}
                       {!caught && <Text style={styles.speciesStatus}>{ru ? "Не пойман" : "Not caught"}</Text>}
                  </Pressable>;
                })}
                </View>
              </>
            )}

          </ScrollView>
        </Animated.View>
      </View>
      {detailCatch && (
        <CatchDetailModal
          catch={detailCatch}
          onClose={closeDetail}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#eee5d1" },
  topbar: { height: 56, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  back: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  topTitle: { color: "#625b4b", fontSize: 10, fontWeight: "700", letterSpacing: 2 },
  book: { flex: 1 },
  page: { flex: 1, backgroundColor: "#eee5d1", overflow: "hidden" },
  pageContent: { flexGrow: 1, paddingHorizontal: 28, paddingTop: 28, paddingBottom: 28 },
  heading: { color: "#302c25", fontFamily: "Georgia", fontSize: 38, lineHeight: 44 },
  detailHeading: { flexDirection: "row", alignItems: "center", gap: 8 },
  warningBox: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 12, paddingHorizontal: 12, paddingVertical: 10, borderWidth: 1, borderColor: "#c99a7c", backgroundColor: "#f1e2d2" },
  warningText: { flex: 1, color: "#8b452f", fontSize: 11, fontWeight: "600" },
  scientific: { color: "#82745d", fontFamily: "Georgia", fontStyle: "italic", fontSize: 15, marginTop: 6 },
  selectedSpeciesArt: { width: 160, height: 96, alignSelf: "center", marginTop: 16 },
  speciesDescriptionLabel: { color: "#8a7a60", fontSize: 9, fontWeight: "700", letterSpacing: 1.4, marginTop: 22, marginBottom: 7 },
  speciesDescriptionText: { color: "#5f5749", fontSize: 14, lineHeight: 21 },
  fishstats: {fontSize: 16, color: "#5f5749", padding: 12},
  lureRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 10, borderBottomWidth: 1, borderColor: "#d5c9b2" },
  lureName: { color: "#39352c", fontSize: 14 },
  lureCount: { minWidth: 28, color: "#6d6353", fontSize: 13, fontWeight: "700", textAlign: "right", fontVariant: ["tabular-nums"] },
  rule: { height: 1, backgroundColor: "#c8baa0", marginVertical: 24 },
  stats: { flexDirection: "row", alignItems: "center", gap: 30 },
  speciesSearch: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 9, paddingHorizontal: 12, marginBottom: 24, borderWidth: 1, borderColor: "#c8baa0", borderRadius: 4, backgroundColor: "#f4ecdb" },
  speciesSearchInput: { flex: 1, paddingVertical: 9, color: "#39352c", fontSize: 14 },
  statNumber: { color: "#39352c", fontFamily: "Georgia", fontSize: 30 },
  statLabel: { color: "#8a7a60", fontSize: 9, fontWeight: "700", letterSpacing: 1.4, marginTop: 4 },
  statDivider: { height: 38, width: 1, backgroundColor: "#c8baa0" },
  sectionLabel: { color: "#8a7a60", fontSize: 10, fontWeight: "700", letterSpacing: 1.6, marginTop: 38, marginBottom: 12 },
  filters: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginBottom: 12 },
  filter: { flexGrow: 1, minHeight: 44, paddingHorizontal: 8, justifyContent: "center", alignItems: "center", borderWidth: 1, borderColor: "#c8baa0", borderRadius: 4 },
  filterSelected: { backgroundColor: "#5c604b", borderColor: "#5c604b" },
  filterText: { color: "#625b4b", fontSize: 11, fontWeight: "600" },
  filterTextSelected: { color: "#f5eddc" },
  speciesGrid: { flexDirection: "row", flexWrap: "wrap" },
  speciesRow: { width: "33.333%", alignItems: "center", paddingHorizontal: 3, paddingVertical: 12, borderBottomWidth: 1, borderColor: "#d5c9b2" },
  speciesNameRow: { width: "100%", flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4, paddingHorizontal: 2 },
  speciesName: { flexShrink: 1, color: "#39352c", fontFamily: "Georgia", fontSize: 13, textAlign: "center", minHeight: 34, marginTop: 4 },
  speciesCatchCount: { marginTop: 3, paddingHorizontal: 6, paddingVertical: 2, backgroundColor: "#ded2ba", color: "#6d6353", fontSize: 9, textAlign: "center", overflow: "hidden" },
  speciesStatus: { color: "#82745d", fontSize: 10, textAlign: "center", marginTop: 2 },
  speciesArt: { width: 82, height: 64, alignItems: "center", justifyContent: "center" },
  fishImage: { width: 82, height: 64 },
  uncaughtText: { color: "#8a8376" },
  photoEmpty: { backgroundColor: "#ded2ba", alignItems: "center", justifyContent: "center" },
  body: { color: "#6d6353", fontSize: 13, lineHeight: 19 },
  record: { flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 12, borderBottomWidth: 1, borderColor: "#d5c9b2" },
  recordPhoto: { width: 68, height: 68, borderWidth: 4, borderColor: "#faf5e9" },
  recordInfo: { flex: 1, gap: 5 },
  recordDate: { color: "#39352c", fontFamily: "Georgia", fontSize: 16 },
  empty: { color: "#746956", fontSize: 14, lineHeight: 22, marginTop: 22 },
  loader: { marginTop: 50 },
  footer: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: "auto", paddingTop: 48 },
  footerLine: { height: 1, flex: 1, backgroundColor: "#d5c9b2" },
  footerText: { color: "#9b8d74", fontSize: 8, letterSpacing: 1 },
});
