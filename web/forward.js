const forward = (search) => {
  const target = new URL("../thebird-almostnode/", self.location);
  const sandbox = new URLSearchParams(search).get("sandbox");
  if (sandbox) target.searchParams.set("sandbox", sandbox);
  return target.href;
};
