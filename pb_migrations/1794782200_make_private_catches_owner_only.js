/// <reference path="../pb_data/types.d.ts" />
migrate((app) => {
  const catches = app.findCollectionByNameOrId("catches");
  const publicOrOwner = "is_public = true || user_id = @request.auth.id";
  catches.listRule = publicOrOwner;
  catches.viewRule = publicOrOwner;
  return app.save(catches);
}, (app) => {
  const catches = app.findCollectionByNameOrId("catches");
  catches.listRule = "";
  catches.viewRule = "";
  return app.save(catches);
});
