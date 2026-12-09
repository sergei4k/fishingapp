// Add new accounts to the existing community chat, regardless of signup method.
onRecordAfterCreateSuccess((e) => {
  try {
    const groupId = "1i0v9d8jawby25l";
    e.app.findRecordById("groups", groupId);
    const existing = e.app.findRecordsByFilter(
      "group_members",
      "group_id = {:groupId} && user_id = {:userId}",
      "",
      1,
      0,
      { groupId: groupId, userId: e.record.id },
    );
    if (existing.length === 0) {
      const member = new Record(e.app.findCollectionByNameOrId("group_members"));
      member.set("group_id", groupId);
      member.set("user_id", e.record.id);
      member.set("status", "approved");
      e.app.save(member);
    }
  } catch (err) {
    console.log("auto-join main chat error:", err);
  }
  e.next();
}, "users");
