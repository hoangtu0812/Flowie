"""SQL statements of the UI Map, kept in one place for schema review.

VI: Các câu SQL của UI Map, gom một chỗ để rà khi schema đổi.
"""

from sqlalchemy import TextClause, text

REPOSITORY_SELECT = text(
    "SELECT id,project_id,name FROM project_repositories WHERE id=:id AND workspace_id=:workspace"
)

SCREEN_SELECT = text("SELECT * FROM ui_screens WHERE id=:id AND workspace_id=:workspace")

SCREEN_SELECT_FOR_UPDATE = text(
    "SELECT * FROM ui_screens WHERE id=:id AND workspace_id=:workspace FOR UPDATE"
)

SCREEN_BY_KEY_FOR_UPDATE = text(
    "SELECT * FROM ui_screens WHERE repository_id=:repository AND key=:key FOR UPDATE"
)

SCREEN_COUNT = text("SELECT count(*) FROM ui_screens WHERE repository_id=:repository")

CANVAS_SCREENS = text("""SELECT id,key,name,links,x,y,version,spec->>'purpose' AS purpose,updated_at AS "updatedAt"
    FROM ui_screens WHERE repository_id=:repository ORDER BY key LIMIT 1000""")

CANVAS_PROPOSALS = text("""SELECT r.id AS "revisionId",r.screen_id AS "screenId",r.base_version AS "baseVersion",r.links,
    r.created_at AS "createdAt",i.id AS "issueId",i.identifier,i.title
    FROM ui_screen_revisions r JOIN ui_screens s ON s.id=r.screen_id
    LEFT JOIN issues i ON i.id=r.issue_id
    WHERE s.repository_id=:repository AND r.status='PROPOSED' ORDER BY r.created_at""")

REVISIONS_SELECT = text("""SELECT r.id,r.status,r.version,r.base_version AS "baseVersion",r.name,
    r.change_summary AS "changeSummary",r.actor_id AS "actorId",u.name AS "actorName",
    r.created_at AS "createdAt",r.applied_at AS "appliedAt",
    i.id AS "issueId",i.identifier AS "issueIdentifier",i.title AS "issueTitle"
    FROM ui_screen_revisions r LEFT JOIN users u ON u.id=r.actor_id LEFT JOIN issues i ON i.id=r.issue_id
    WHERE r.screen_id=:screen ORDER BY r.version DESC NULLS FIRST,r.created_at DESC LIMIT 200""")

REVISION_SELECT = text(
    "SELECT * FROM ui_screen_revisions WHERE id=:id AND screen_id=:screen"
)

REVISION_BY_VERSION = text(
    "SELECT * FROM ui_screen_revisions WHERE screen_id=:screen AND version=:version"
)

REVISION_SCREEN = text("SELECT screen_id FROM ui_screen_revisions WHERE id=:id")

PROPOSAL_SELECT = text(
    "SELECT id FROM ui_screen_revisions WHERE screen_id=:screen AND issue_id=:issue AND status='PROPOSED'"
)

REVISION_COUNT = text("SELECT count(*) FROM ui_screen_revisions WHERE screen_id=:screen")

SCREEN_INSERT = text("""INSERT INTO ui_screens(id,workspace_id,repository_id,key,name,x,y,created_by,updated_by)
    VALUES (:id,:workspace,:repository,:key,:name,:x,:y,:actor,:actor)
    ON CONFLICT (repository_id,key) DO NOTHING RETURNING id""")

SCREEN_APPLY = text("""UPDATE ui_screens SET name=:name,html=:html,links=CAST(:links AS jsonb),spec=CAST(:spec AS jsonb),version=:version,
    updated_by=:actor,updated_at=:now WHERE id=:id""")

SCREEN_MOVE = text("UPDATE ui_screens SET x=:x,y=:y WHERE id=:id")

SCREEN_DELETE = text("DELETE FROM ui_screens WHERE id=:id")

REVISION_INSERT = text("""INSERT INTO ui_screen_revisions(id,screen_id,status,version,base_version,name,html,links,spec,
    issue_id,change_summary,actor_id,created_at,applied_at)
    VALUES (:id,:screen,:status,:version,:base,:name,:html,CAST(:links AS jsonb),CAST(:spec AS jsonb),:issue,:summary,:actor,:now,:applied)""")

PROPOSAL_UPDATE = text("""UPDATE ui_screen_revisions SET base_version=:base,name=:name,html=:html,
    links=CAST(:links AS jsonb),spec=CAST(:spec AS jsonb),change_summary=:summary,actor_id=:actor,created_at=:now WHERE id=:id""")

REVISION_MARK_APPLIED = text(
    "UPDATE ui_screen_revisions SET status='APPLIED',version=:version,applied_at=:now WHERE id=:id"
)

REVISION_DELETE = text("DELETE FROM ui_screen_revisions WHERE id=:id")

ISSUE_PROPOSALS = text("""SELECT r.id AS "revisionId",r.base_version AS "baseVersion",r.change_summary AS "changeSummary",
    r.created_at AS "createdAt",s.id AS "screenId",s.key,COALESCE(NULLIF(r.name,''),s.name) AS name,s.version,
    s.repository_id AS "repositoryId",pr.name AS "repositoryName"
    FROM ui_screen_revisions r JOIN ui_screens s ON s.id=r.screen_id JOIN project_repositories pr ON pr.id=s.repository_id
    WHERE r.issue_id=:issue AND r.status='PROPOSED' ORDER BY pr.name,s.key""")

ISSUE_PROPOSALS_FOR_UPDATE = text("""SELECT r.id AS revision_id,s.* FROM ui_screen_revisions r JOIN ui_screens s ON s.id=r.screen_id
    WHERE r.issue_id=:issue AND r.status='PROPOSED' AND s.workspace_id=:workspace ORDER BY s.id FOR UPDATE OF s""")

KIT_SELECT = text("""SELECT head,components,guidelines,version,updated_at AS "updatedAt" FROM ui_kits WHERE repository_id=:repository""")

KIT_HEAD = text("SELECT head FROM ui_kits WHERE repository_id=:repository")

KIT_ENSURE = text("INSERT INTO ui_kits(repository_id) VALUES (:repository) ON CONFLICT (repository_id) DO NOTHING")

KIT_LOCK = text("SELECT head,components,guidelines,version FROM ui_kits WHERE repository_id=:repository FOR UPDATE")

KIT_UPDATE = text("""UPDATE ui_kits SET head=:head,components=:components,guidelines=:guidelines,version=:version,updated_by=:actor,updated_at=:now
    WHERE repository_id=:repository""")


def linked_fds_sql(policy) -> TextClause:
    """FDS documents linked to a task that the caller may read (DTD-1124).
    VI: Các FDS liên kết với task mà người gọi đọc được (DTD-1124)."""
    return text(f"""SELECT d.title,d.content FROM document_links dl JOIN documents d ON d.id=dl.document_id
        WHERE dl.issue_id=:issue AND d.doc_type='FDS' AND {policy.document_clause("d")} ORDER BY d.title""")

FLOWS_SELECT = text("""SELECT f.id,f.key,f.name,f.description,f.fds_ref AS "fdsRef",f.steps,f.version,
    f.updated_at AS "updatedAt",i.identifier AS "issueIdentifier"
    FROM ui_flows f LEFT JOIN issues i ON i.id=f.issue_id WHERE f.repository_id=:repository ORDER BY f.name,f.key""")

FLOW_LOCK = text("SELECT id,version FROM ui_flows WHERE repository_id=:repository AND key=:key FOR UPDATE")

FLOW_INSERT = text("""INSERT INTO ui_flows(id,workspace_id,repository_id,key,name,description,fds_ref,steps,issue_id,updated_by)
    VALUES (:id,:workspace,:repository,:key,:name,:description,:fds,CAST(:steps AS jsonb),:issue,:actor)""")

FLOW_UPDATE = text("""UPDATE ui_flows SET name=:name,description=:description,fds_ref=:fds,steps=CAST(:steps AS jsonb),
    issue_id=:issue,updated_by=:actor,updated_at=:now,version=version+1 WHERE id=:id RETURNING version""")

FLOW_DELETE = text("DELETE FROM ui_flows WHERE repository_id=:repository AND key=:key RETURNING id")

COMMENTS_SELECT = text("""SELECT c.id,c.parent_id AS "parentId",c.revision_id AS "revisionId",c.x,c.y,c.body,
    c.author_id AS "authorId",u.name AS "authorName",c.created_at AS "createdAt",c.resolved_at AS "resolvedAt"
    FROM ui_screen_comments c LEFT JOIN users u ON u.id=c.author_id
    WHERE c.screen_id=:screen AND (CAST(:all AS boolean) OR (c.parent_id IS NULL AND c.resolved_at IS NULL)
        OR EXISTS (SELECT 1 FROM ui_screen_comments p WHERE p.id=c.parent_id AND p.resolved_at IS NULL))
    ORDER BY c.created_at LIMIT 500""")

COMMENT_SELECT = text("SELECT * FROM ui_screen_comments WHERE id=:id AND workspace_id=:workspace")

COMMENT_INSERT = text("""INSERT INTO ui_screen_comments(id,workspace_id,screen_id,revision_id,parent_id,x,y,body,author_id,created_at)
    VALUES (:id,:workspace,:screen,:revision,:parent,:x,:y,:body,:author,:now)""")

COMMENT_RESOLVE = text("UPDATE ui_screen_comments SET resolved_at=:now,resolved_by=:actor WHERE id=:id")

OPEN_COMMENT_COUNTS = text("""SELECT c.screen_id AS "screenId",count(*)::int AS open FROM ui_screen_comments c
    JOIN ui_screens s ON s.id=c.screen_id WHERE s.repository_id=:repository AND c.parent_id IS NULL AND c.resolved_at IS NULL
    GROUP BY c.screen_id""")

SCREENS_MOVE = text("""UPDATE ui_screens s SET x=p.x,y=p.y
    FROM unnest(CAST(:ids AS text[]),CAST(:xs AS float8[]),CAST(:ys AS float8[])) AS p(id,x,y)
    WHERE s.id=p.id AND s.repository_id=:repository RETURNING s.id""")

SCREENS_ON_CANVAS = text("SELECT id FROM ui_screens WHERE repository_id=:repository AND id=ANY(CAST(:ids AS text[]))")
