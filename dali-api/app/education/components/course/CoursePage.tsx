import { useNavigate } from "react-router";
import { Eye } from "lucide-react";
import { buttonClasses } from "~/components/ui/Button";
import { Notice } from "~/components/ui/Notice";
import { Link } from "react-router";
import type { CoursePageData } from "~/education/lib/course-page.server";
import type { OfferingSurface } from "~/education/lib/offering-surface";
import { CourseHub } from "~/education/components/CourseHub";
import { OfferingSignUpPage } from "~/education/components/OfferingSignUpPage";
import { ManageCourse } from "~/education/components/manage/ManageCourse";
import { manageCoursePath } from "~/education/lib/studio-model";

function PreviewNotice({ base, showing }: { base: string; showing: "student" | "applicant" }) {
  const navigate = useNavigate();
  return (
    <Notice
      icon={Eye}
      onClose={() => navigate(base)}
      action={
        <>
          <Link to={showing === "student" ? `${base}?as=applicant` : `${base}?as=student`} className={buttonClasses("ghost")}>
            {showing === "student" ? "See the sign-up page" : "See the course"}
          </Link>
          <Link to={base} className={buttonClasses("secondary")}>
            Back to instructor view
          </Link>
        </>
      }
    >
      {showing === "student" ? "This is what students see" : "This is the sign-up page. You can sign up here too"}
    </Notice>
  );
}

export function CoursePage({ surface, data }: { surface: OfferingSurface; data: CoursePageData }) {
  const base = `${surface.base}/${data.course.id}`;
  if (data.view === "manage") return <ManageCourse course={data.course} data={data.manage} ownPlace={data.ownPlace} />;
  const manage = data.ownPlace && (
    <Link to={manageCoursePath(data.course.id)} className={buttonClasses("secondary")}>
      Manage
    </Link>
  );
  return (
    <div className="flex flex-col gap-6">
      {data.preview && <PreviewNotice base={base} showing={data.view === "student" ? "student" : "applicant"} />}
      {data.view === "student" ? (
        <CourseHub course={data.course} data={data.hub} basePath={base} preview={data.preview} headerAction={manage} />
      ) : (
        <OfferingSignUpPage {...data.signUp} course={data.course} base={surface.base} headerAction={manage} />
      )}
    </div>
  );
}
