import sqlite3

from app.repositories.project_repository import ProjectRepository
from app.repositories.sample_repository import SampleRepository

INSERT_SAMPLE = (
    "INSERT INTO samples (image_name, image_path, project_id, data, is_labeled) "
    "VALUES (?, ?, ?, ?, ?)"
)


def test_filter_has_control_points_logic(tmp_path):
    db_path = str(tmp_path / "test.db")
    ProjectRepository(db_path)._init_db()
    repo = SampleRepository(db_path)
    repo._init_db()

    with sqlite3.connect(db_path) as conn:
        conn.execute("INSERT INTO projects (id, name) VALUES (1, 'Test Project')")
        conn.execute(
            INSERT_SAMPLE,
            ("has_cp.jpg", "p1.jpg", 1, '{"control_points": [{"x":0.1, "y":0.1}, {"x":0.2, "y":0.2}]}', 1),
        )
        conn.execute(INSERT_SAMPLE, ("empty_cp.jpg", "p2.jpg", 1, '{"control_points": []}', 1))
        conn.execute(INSERT_SAMPLE, ("no_cp_field.jpg", "p3.jpg", 1, '{"bboxes": []}', 1))
        conn.execute(INSERT_SAMPLE, ("null_cp.jpg", "p4.jpg", 1, '{"control_points": null}', 1))
        conn.commit()

    res = repo.get_all_samples(project_id=1, has_control_points=True)
    assert len(res) == 1
    assert res[0].filename == "has_cp.jpg"

    res = repo.get_all_samples(project_id=1, has_control_points=False)
    assert len(res) == 3
    filenames = [s.filename for s in res]
    assert set(filenames) == {"empty_cp.jpg", "no_cp_field.jpg", "null_cp.jpg"}


def test_filter_has_trajectory_includes_waypoints_and_3d(tmp_path):
    db_path = str(tmp_path / "test_traj.db")
    ProjectRepository(db_path)._init_db()
    repo = SampleRepository(db_path)
    repo._init_db()

    with sqlite3.connect(db_path) as conn:
        conn.execute("INSERT INTO projects (id, name) VALUES (1, 'Test Project')")
        conn.execute(
            INSERT_SAMPLE,
            (
                "wp_only.jpg",
                "p1.jpg",
                1,
                '{"waypoints": [{"x":0.5,"y":0.9},{"x":0.5,"y":0.5}], "control_points": []}',
                1,
            ),
        )
        conn.execute(
            INSERT_SAMPLE,
            (
                "t3d_only.jpg",
                "p2.jpg",
                1,
                '{"waypoints": [], "control_points": [], "trajectory_3d": [{"t":0,"x":0,"y":0}]}',
                1,
            ),
        )
        conn.execute(
            INSERT_SAMPLE,
            (
                "no_traj.jpg",
                "p3.jpg",
                1,
                '{"waypoints": [], "control_points": [], "trajectory_3d": []}',
                1,
            ),
        )
        conn.commit()

    has_res = [s.filename for s in repo.get_all_samples(project_id=1, has_control_points=True)]
    assert set(has_res) == {"wp_only.jpg", "t3d_only.jpg"}

    no_res = [s.filename for s in repo.get_all_samples(project_id=1, has_control_points=False)]
    assert no_res == ["no_traj.jpg"]
