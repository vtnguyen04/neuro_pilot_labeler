from unittest.mock import MagicMock

from app.domain.models.label import BBox, LabelData
from app.domain.models.project import Project
from app.domain.models.sample import Sample
from app.domain.services.project_service import ProjectService


def test_merge_projects_logic():
    mock_project_repo = MagicMock()
    mock_sample_repo = MagicMock()
    service = ProjectService(mock_project_repo, mock_sample_repo)

    p1 = Project(id=1, name="P1", classes=["car", "truck"], commands=["GO"])
    p2 = Project(id=2, name="P2", classes=["pedestrian", "car"], commands=["STOP", "GO"])

    def get_project(pid):
        if pid == 1:
            return p1
        if pid == 2:
            return p2
        return None

    mock_project_repo.get_project.side_effect = get_project
    mock_project_repo.create_project.return_value = 3

    s1 = Sample(
        filename="s1.jpg",
        image_path="p1/s1.jpg",
        project_id=1,
        is_labeled=True,
        label_data=LabelData(bboxes=[BBox(cx=0.5, cy=0.5, w=0.1, h=0.1, category=0)], command=0),
    )
    s2 = Sample(
        filename="s2.jpg",
        image_path="p2/s2.jpg",
        project_id=2,
        is_labeled=True,
        label_data=LabelData(bboxes=[BBox(cx=0.1, cy=0.1, w=0.1, h=0.1, category=0)], command=0),
    )

    mock_sample_repo.get_all_samples.side_effect = (
        lambda limit, project_id, **kwargs: [s1] if project_id == 1 else [s2]
    )

    new_id = service.merge_projects([1, 2], "Merged", "Desc")

    assert new_id == 3
    mock_project_repo.create_project.assert_called_once()
    created_project = mock_project_repo.create_project.call_args[0][0]
    assert created_project.classes == ["car", "truck", "pedestrian"]
    assert created_project.commands == ["GO", "STOP"]

    assert mock_sample_repo.copy_sample_to_project.call_count == 2

    args1 = mock_sample_repo.copy_sample_to_project.call_args_list[0][0]
    assert args1[2] == 3
    assert args1[3] == {0: 0, 1: 1}
    assert args1[4] == {0: 0}

    args2 = mock_sample_repo.copy_sample_to_project.call_args_list[1][0]
    assert args2[3] == {0: 2, 1: 0}
    assert args2[4] == {0: 1, 1: 0}
