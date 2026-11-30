import { uidOf, sameUid, tagOk } from "../model";
import { deriveDeterministicUid, buildGlobalId } from "../services/identityService";
import { statusRank } from "../services/chatService";
import { isPeerFresh } from "../services/presenceService";

export function runMeshSelfChecks(): boolean {
  const uidA = deriveDeterministicUid("neetu", "1234", "salt-a");
  const uidB = deriveDeterministicUid("neetu", "1234", "salt-b");
  const tagA = buildGlobalId("neetu", "mrt", uidA);
  return (
    uidA !== uidB &&
    tagOk(tagA) &&
    uidOf(tagA) === uidA &&
    sameUid(tagA, `@other@mrt#${uidA}`) &&
    statusRank("read") > statusRank("delivered") &&
    isPeerFresh(Date.now() - 5000, 25000) &&
    !isPeerFresh(Date.now() - 40000, 25000)
  );
}
